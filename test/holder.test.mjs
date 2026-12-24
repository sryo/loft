// Pins when holder.js adds its display and when it lets it go, by running the
// file itself under node:vm against a fake macOS with its own clock: never while
// the screen sleeps, nor in the second after it wakes. Either makes macOS lose
// the built-in panel until a reboot.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "holder.js"), "utf8");
const LEAVE = "/leave";

// asleep(t), leave(t), owner(t): the world at t ms. Answers when the display was added and when the holder ended.
function hold({ asleep = () => false, leave = () => false, owner = null, windows = () => [], limit = 60000 }) {
  let now = 0;
  const out = { said: null, added: null, ended: null, tasks: 0 };
  const LIMIT = new Error("limit");
  const rect = (x, y, w, h) => ({ origin: { x, y }, size: { width: w, height: h } });
  const nil = { isNil: () => true }, obj = { isNil: () => false };
  const $ = (v) => ({ dataUsingEncoding: () => v, js: v });
  Object.assign($, {
    NSFileHandle: { fileHandleWithStandardOutput: { writeData: (d) => { out.said = JSON.parse(d); } } },
    NSDate: { dateWithTimeIntervalSinceNow: (s) => s },
    NSApplication: { sharedApplication: { setActivationPolicy() {} } },
    NSApp: { nextEventMatchingMaskUntilDateInModeDequeue: (_m, s) => { now += Math.max(1, s * 1000); if (now > limit) throw LIMIT; return nil; }, sendEvent() {} },
    NSOperationQueue: { mainQueue: {} },
    NSEvent: { mouseLocation: { x: 700, y: 400 } },
    NSTask: { launchedTaskWithLaunchPathArguments: () => { out.tasks++; } },
    NSFileManager: { defaultManager: { fileExistsAtPath: (p) => p === LEAVE && leave(now) } },
    CGMainDisplayID: () => 1,
    CGDisplayIsAsleep: () => (asleep(now) ? 1 : 0),
    CGDisplayBounds: (id) => (id === 1 ? rect(0, 0, 1710, 1112) : rect(-1280, 1112, 1280, 800)),
    CGVirtualDisplayDescriptor: { alloc: { init: { setDispatchQueue() {} } } },
    CGVirtualDisplay: { alloc: { initWithDescriptor: () => { out.added = now; return { ...obj, displayID: 9, applySettings: () => true }; } } },
    CGVirtualDisplaySettings: { alloc: { init: {} } },
    CGVirtualDisplayMode: { alloc: { initWithWidthHeightRefreshRate: () => obj } },
    CGWindowListCopyWindowInfo: () => windows(now),
    kill: () => (owner && owner(now) ? 0 : -1),
  });
  const ObjC = { import() {}, bindFunction() {}, castRefToObject: (x) => x, deepUnwrap: (x) => x };
  const world = vm.createContext({ $, ObjC, Ref: () => [], Date: { now: () => now }, console });
  vm.runInContext(SRC, world);
  try { world.run(["1280", "800", "12800800", owner ? "42" : "0", LEAVE]); out.ended = now; } catch (e) { if (e !== LIMIT) throw e; }
  return out;
}

test("S1: asked to go with the screen awake, the holder ends within a quarter second", () => {
  const r = hold({ leave: (t) => t >= 5000 });
  assert.ok(r.ended >= 5000 && r.ended <= 5250, `ended at ${r.ended}`);
});

test("S1: asked to go while the screen sleeps, it ends only once the screen has been awake a second", () => {
  const r = hold({ leave: (t) => t >= 5000, asleep: (t) => t >= 3000 && t < 20000 });
  assert.ok(r.ended >= 21000 && r.ended <= 21500, `ended at ${r.ended}`);
});

test("S1: asked to go just as the screen wakes, it still waits that second", () => {
  const r = hold({ leave: (t) => t >= 20010, asleep: (t) => t >= 3000 && t < 20000 });
  assert.ok(r.ended >= 20900 && r.ended <= 21500, `ended at ${r.ended}`);
});

test("S1: an owner gone, or windows gone, while the screen sleeps waits for the wake too, and never wakes it", () => {
  const asleep = (t) => t >= 3000 && t < 200000;
  for (const owner of [(t) => t < 5000, () => true]) {
    const r = hold({ owner, asleep, limit: 400000 });
    assert.ok(r.ended >= 201000 && r.ended <= 203500, `ended at ${r.ended}`);
    assert.equal(r.tasks, 0);
  }
});

test("S1: a screen that never wakes gets no display", () => {
  const r = hold({ asleep: () => true });
  assert.equal(r.added, null);
  assert.equal(r.said.ok, false);
  assert.match(r.said.error, /asleep/);
});

test("S1: a screen that wakes in time gets its display then", () => {
  const r = hold({ asleep: (t) => t < 800, leave: (t) => t >= 5000 });
  assert.ok(r.added >= 1800 && r.added < 2100, `added at ${r.added}`);
  assert.equal(r.said.ok, true);
});

test("S1: a window that arrives while an empty loft waits for the wake keeps it up", () => {
  const w = { kCGWindowLayer: 0, kCGWindowBounds: { X: -1280, Y: 1112, Width: 1280, Height: 800 } };
  const r = hold({ owner: () => true, asleep: (t) => t >= 3000 && t < 200000, windows: (t) => (t > 150000 ? [w] : []), limit: 400000 });
  assert.equal(r.ended, null);
});
