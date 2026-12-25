// Pins how the probe borrows a browser: one that isn't running is started
// shown but behind (an Apple Event would start it hidden, and its pages read
// hidden on the loft too), and only that one is quit after.
import { test } from "node:test";
import assert from "node:assert/strict";
import { borrow } from "../bench/apps.mjs";

// running: is it up; urls: what its tabs show when it is given back.
function world({ running, urls = [] }) {
  const log = [];
  return {
    log,
    exec: (cmd, args) => { log.push([cmd, ...args].join(" ")); running = true; },
    jxa: (src) => {
      if (src.includes("running()")) return running;
      if (src.includes("quit()")) { log.push("quit"); running = false; return 1; }
      return urls;
    },
  };
}

test("a browser that isn't running starts in the background, shown, and is quit after", async () => {
  const w = world({ running: false, urls: ["favorites://"] });
  const back = await borrow("Safari", w);
  assert.deepEqual(w.log, ["open -g -a Safari"]);
  back();
  assert.deepEqual(w.log, ["open -g -a Safari", "quit"]);
});

test("a browser already running is neither started nor quit", async () => {
  const w = world({ running: true, urls: ["favorites://"] });
  (await borrow("Safari", w))();
  assert.deepEqual(w.log, []);
});

test("one that came back with the user's pages stays open", async () => {
  const w = world({ running: false, urls: ["favorites://", "https://example.com/"] });
  (await borrow("Safari", w))();
  assert.deepEqual(w.log, ["open -g -a Safari"]);
});

test("one that never starts is an error, not a hidden launch", async () => {
  const w = world({ running: false });
  await assert.rejects(borrow("Safari", { ...w, exec: () => {}, waitMs: 60 }), /Safari did not start/);
});
