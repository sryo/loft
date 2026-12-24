// Stands in for holder.js: answers like the JXA holder, per FAKE_HOLDER
// ("ok", "fail", "mute", "cap1" (below), or "smaller": a 1280x800 display whatever was asked), then stays alive until killed. Its displayId is 77
// for the first loft of a size (serial w*10000+h) and 77 + serial for later ones,
// so tests can see the serial it got.
const [w, h, serial, owner] = process.argv.slice(2).map(Number);
const leave = process.argv[6];
let mode = process.env.FAKE_HOLDER || "ok";
// "cap1": macOS at its limit with one loft up: no display while another loft's record is there.
if (mode === "cap1") {
  const { readdirSync, existsSync, writeFileSync } = await import("node:fs");
  const home = process.env.LOFT_HOME;
  let n = existsSync(home + "/holder.json") ? 1 : 0;
  try { n += readdirSync(home + "/lofts").filter((f) => f.endsWith(".json")).length; } catch {}
  if (n) writeFileSync(home + "/at-limit", "");
  mode = n ? "fail" : "ok";
}
if (mode === "fail") { console.log(JSON.stringify({ ok: false, error: "CGVirtualDisplay returned no display" })); process.exit(1); }
if (mode === "ok" || mode === "smaller") console.log(JSON.stringify({ ok: true, displayId: serial === w * 10000 + h ? 77 : 77 + serial, x: 1512, y: 0, w: mode === "smaller" ? 1280 : w, h: mode === "smaller" ? 800 : h }));
// As holder.js does: it exits once its owner is gone or its leave file is there, but
// never while the screen sleeps ($LOFT_HOME/asleep is there). A signal in that
// time is the bug that blacked out the user's screen, so it leaves a mark.
const { existsSync, writeFileSync } = await import("node:fs");
const asleep = () => existsSync(process.env.LOFT_HOME + "/asleep");
process.on("SIGTERM", () => { if (asleep()) writeFileSync(process.env.LOFT_HOME + "/blackout", ""); process.exit(0); });
let gone = false;
setInterval(() => {
  if (owner) try { process.kill(owner, 0); } catch { gone = true; }
  if ((gone || (leave && existsSync(leave))) && !asleep()) process.exit(0);
}, 30);
