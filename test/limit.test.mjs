// Phone-sized lofts, and what an agent hears when macOS has no room for another
// display: macOS takes only a few displays at once (live, M4: the built-in, one
// external and two lofts), so a loft left up keeps another from coming up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE = join(ROOT, "test", "fakes", "fake-holder.mjs");

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), "loft-test-"));
  const env = { ...process.env, LOFT_HOME: home, LOFT_HOLDER: JSON.stringify(["node", FAKE]), LOFT_WAIT_MS: "1500", LOFT_WAKE: JSON.stringify(["true"]) };
  const run = (mode, ...args) => spawnSync("node", [join(ROOT, "loft.mjs"), ...args], { env: { ...env, FAKE_HOLDER: mode }, encoding: "utf8" });
  t.after(() => { run("ok", "down", "--all"); rmSync(home, { recursive: true, force: true }); });
  // An up that runs in the background, as an agent's call that waits.
  const start = (mode, ...args) => new Promise((resolve) => {
    const t0 = Date.now(), c = spawn("node", [join(ROOT, "loft.mjs"), ...args], { env: { ...env, FAKE_HOLDER: mode } });
    let out = ""; c.stdout.on("data", (d) => (out += d));
    c.on("exit", (code) => resolve({ code, o: JSON.parse(out), ms: Date.now() - t0 }));
  });
  return { home, run, start };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("P1: a phone-sized loft comes up at the size asked", (t) => {
  const { run } = setup(t);
  for (const s of ["390x844", "320x568", "240x240"]) {
    const r = run("ok", "up", s, "--new", "--json");
    assert.equal(r.status, 0, s + " " + r.stdout);
    const o = JSON.parse(r.stdout);
    assert.deepEqual([o.bounds.w, o.bounds.h].join("x"), s);
  }
  const r = run("ok", "up", "200x400", "--new", "--json");
  assert.equal(r.status, 2);
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, code: "bad_size", error: "size must be WIDTHxHEIGHT, from 240x240 to 5120x2880 (got 200x400)" });
});

test("P2: holder.js gives a small display a physical size macOS keeps at 1x", () => {
  // Live: at 96 dpi, macOS made 320x568 a 160x284 display and 360x360 a 180x180
  // one; with each side at least 150mm, every size from 240 up came up as asked.
  const h = readFileSync(join(ROOT, "holder.js"), "utf8");
  assert.match(h, /width: Math\.max\(MIN_MM, Math\.round\(w \* 25\.4 \/ 96\)\), height: Math\.max\(MIN_MM, Math\.round\(h \* 25\.4 \/ 96\)\)/);
  assert.match(h, /const MIN_MM = 150;/);
});

test("D1: with lofts up, a display macOS won't add is display_limit, naming them and how to free one", (t) => {
  const { run, home } = setup(t);
  assert.equal(run("ok", "up", "1280x800", "--id", "busy", "--label", "Documents").status, 0);
  for (const mode of ["fail", "mute"]) {
    const r = run(mode, "up", "1280x800", "--new", "--json");
    assert.equal(r.status, 1, mode);
    const o = JSON.parse(r.stdout);
    assert.equal(o.code, "display_limit", mode + ": " + o.error);
    assert.match(o.error, /macOS took no more displays/);
    assert.match(o.error, /1 loft is up: busy 1280x800 \(Documents\)/);
    assert.match(o.error, /loft down busy/);
  }
  assert.equal(existsSync(join(home, "lofts", "loft-1.json")), false);
});

test("D1: with no loft up, a failing display is still display_failed", (t) => {
  const { run } = setup(t);
  assert.equal(JSON.parse(run("fail", "up", "--json").stdout).code, "display_failed");
});

test("W1: up --wait waits for a loft to go, then comes up", async (t) => {
  const { run, start } = setup(t);
  assert.equal(run("ok", "up", "1280x800", "--id", "busy").status, 0);
  const waiting = start("cap1", "up", "1280x800", "--new", "--wait", "10", "--json");
  await sleep(800);
  run("ok", "down", "busy");
  const { code, o, ms } = await waiting;
  assert.equal(code, 0, JSON.stringify(o));
  assert.equal(o.up, true);
  assert.ok(ms >= 800 && ms < 6000, `took ${ms}ms`);
});

test("W2: up --wait that runs out is display_limit, saying how long it waited and which lofts hold the displays", async (t) => {
  const { run, start } = setup(t);
  assert.equal(run("ok", "up", "1280x800", "--id", "busy", "--label", "Documents").status, 0);
  const { code, o, ms } = await start("cap1", "up", "1280x800", "--new", "--wait", "1", "--json");
  assert.equal(code, 1);
  assert.equal(o.code, "display_limit");
  assert.match(o.error, /^macOS took no more displays and none went in 1s; 1 loft is up: busy 1280x800 \(Documents\)/);
  assert.ok(ms >= 1000, `gave up after ${ms}ms`);
});

test("W3: two ups waiting at once: the loft that goes lets one through, the other keeps waiting", async (t) => {
  const { run, start } = setup(t);
  assert.equal(run("ok", "up", "1280x800", "--id", "busy").status, 0);
  const a = start("cap1", "up", "1280x800", "--new", "--wait", "4", "--json");
  const b = start("cap1", "up", "1280x800", "--new", "--wait", "4", "--json");
  await sleep(800);
  run("ok", "down", "busy");
  const rs = await Promise.all([a, b]);
  assert.deepEqual(rs.map((r) => r.o.up === true ? "up" : r.o.code).sort(), ["display_limit", "up"], JSON.stringify(rs.map((r) => r.o)));
});

test("W4: --wait takes whole seconds up to 600", (t) => {
  const { run } = setup(t);
  for (const w of ["-1", "x", "601"]) assert.equal(JSON.parse(run("ok", "up", "--wait", w, "--json").stdout).code, "bad_wait", w);
});

test("an owner exiting during --wait cannot start a loft when the slot frees", async (t) => {
  const { home, run, start } = setup(t);
  const owner = spawn("sleep", ["30"]);
  t.after(() => owner.kill());
  assert.equal(run("ok", "up", "--id", "busy").status, 0);
  const waiting = start("cap1", "up", "--new", "--owner", String(owner.pid), "--wait", "5", "--json");
  const seen = join(home, "at-limit");
  for (let i = 0; i < 150 && !existsSync(seen); i++) await sleep(20);
  assert.ok(existsSync(seen), "the owner was alive for the first launch");
  const exited = new Promise(resolve => owner.once("exit", resolve));
  owner.kill();
  await exited;
  assert.equal(run("ok", "down", "busy").status, 0);
  const { code, o } = await waiting;
  assert.equal(o.code, "bad_owner");
  assert.equal(code, 2);
  assert.deepEqual(JSON.parse(run("ok", "list", "--json").stdout), []);
});
