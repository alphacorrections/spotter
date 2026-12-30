// The Almanac link: makes a code that lets the planner app read your workouts and sleep, nothing else.
import { ACT, VIEWS, go, render, backTop, note, esc, toast } from "./ui.js";
import { CLOUD } from "./cloud.js";

const L = { loaded: false, on: false, used: null, code: "", busy: false, err: "" };
async function ask(action, then) {
  L.busy = true; L.err = ""; if (action !== "status") render();
  try { const j = await CLOUD.api("POST", "/functions/v1/almanac", { action }); if (!j || !j.ok) throw new Error((j && j.error) || "Could not reach the server."); then(j); }
  catch (e) { L.err = e.message || "Could not reach the server."; }
  L.busy = false; render();
}
VIEWS.almanac = () => {
  let h = backTop("Almanac", "Your workouts and sleep, in your planner", "goSettings");
  if (!CLOUD.ready() || !CLOUD.on()) return h + note("Sign in first. The link belongs to your account.");
  if (!L.loaded) { L.loaded = true; setTimeout(() => ask("status", (j) => { L.on = !!j.on; L.used = j.used; }), 0); }
  h += `<div class="glass pad">${L.err ? `<p class="small warnt">${esc(L.err)}</p>` : ""}`;
  if (L.code) return h + `<p class="muted">Paste this code in Almanac: <b>Settings, Spotter</b>. It is shown only once.</p>
    <p class="almcode" style="font:700 19px/1.5 ui-monospace,Menlo,monospace;letter-spacing:.04em;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all;margin:10px 0">${esc(L.code)}</p>
    <div class="acts" style="gap:10px"><button class="tp-btn tp-ghost" data-act="almCopy">Copy code</button><button class="tp-btn" data-act="almDone">Done</button></div></div>`;
  h += `<p class="muted">${L.on ? `<b>Linked.</b>${L.used ? " Almanac is using the code." : " Almanac has not used the code yet."}` : "Show your workouts and Oura sleep in Almanac."}</p>
    <div class="acts" style="gap:10px">${L.on ? `<button class="tp-btn tp-ghost" data-act="almOff"${L.busy ? " disabled" : ""}>Turn off</button>` : ""}<button class="tp-btn" data-act="almNew"${L.busy ? " disabled" : ""}>${L.on ? "Make a new code" : "Link Almanac"}</button></div></div>`;
  return h + note("Almanac can read finished workouts and your nightly Oura numbers. It cannot see notes, check-ins, body measurements or friends, and it cannot change anything here.");
};
ACT.goAlmanac = () => { L.loaded = false; go("almanac"); };
ACT.almNew = () => ask("new", (j) => { L.on = true; L.used = null; L.code = j.code; });
ACT.almOff = () => ask("off", () => { L.on = false; L.code = ""; toast("Almanac is unlinked"); });
ACT.almDone = () => { L.code = ""; render(); };
ACT.almCopy = async () => { try { await navigator.clipboard.writeText(L.code); toast("Code copied"); } catch (e) { toast("Could not copy. Press and hold the code instead."); } };
