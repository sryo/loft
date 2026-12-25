// Lends the probe a browser. One that isn't running is started with `open -g`:
// shown, but behind. An Apple Event would start it hidden, and a hidden app's
// pages read hidden on a loft too. Answers the function that gives it back,
// which quits only a browser started here, and only with nothing but its start
// page left (macOS may have reopened the user's pages).
import { execFileSync } from "node:child_process";

const START_PAGE = /^(favorites:|about:|chrome:\/\/newtab)/;

export async function borrow(name, { jxa, exec = execFileSync, waitMs = 10000 }) {
  const app = `Application(${JSON.stringify(name)})`;
  const running = () => jxa(`JSON.stringify(${app}.running())`);
  if (running()) return () => {};
  exec("open", ["-g", "-a", name]);
  for (const began = Date.now(); !running(); await new Promise((r) => setTimeout(r, 50))) {
    if (Date.now() - began > waitMs) throw new Error(`${name} did not start`);
  }
  return () => {
    // A window just closed can linger in the list with no tabs.
    const urls = jxa(`JSON.stringify(${app}.windows().flatMap((w) => { const u = []; try { for (let i = 0; i < w.tabs.length; i++) u.push(w.tabs[i].url() || "about:blank"); } catch (e) {} return u; }))`);
    if (urls.every((u) => START_PAGE.test(u))) jxa(`${app}.quit(); "1"`);
  };
}
