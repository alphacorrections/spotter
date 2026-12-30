// Adding a lift that isn't in the library. Coach searches the web, writes it up and shows it; once you say yes it is
// on everyone's list. The app only ever sends back the id of what Coach wrote, never the write-up itself.
import { S, touch, save, uid, ex, ymd, sharedRow } from "./store.js";
import { ACT, sheet, closeSheet, toast, field, val, icon, esc, gearName, render } from "./ui.js";
import { CLOUD } from "./cloud.js";
import { PICK, openHowTo, drawPicker } from "./v-log.js";

const L = { name: "", note: "", own: null, busy: false, r: null, n: 0, owner: null };
const coach = (body) => CLOUD.api("POST", "/functions/v1/coach", Object.assign({ day: ymd() }, body));
const online = () => CLOUD.ready() && CLOUD.on();
const isUp = (id) => !!document.getElementById(id);

/** What a lift is, in the shape both the preview and the info sheet use. */
export function liftFacts(e) {
  return `<div class="kv"><span>Works</span><b>${esc((e.muscles || []).join(", ") || "—")}</b></div>
    ${(e.secondary || []).length ? `<div class="kv"><span>Helped by</span><b>${esc(e.secondary.join(", "))}</b></div>` : ""}
    <div class="kv"><span>Equipment</span><b>${esc(gearName(e.equipment))}</b></div>`;
}
export function liftSteps(e) {
  const src = (e.sources || []).filter((s) => s && /^https?:\/\//.test(s.url || ""));
  return `<ol class="steps">${(e.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` +
    ((e.tips || []).length ? `<div class="label mt">Watch for</div><ul class="tips mt">${e.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "") +
    (src.length ? `<p class="small muted mt">Read more: ${src.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>`).join(" · ")}</p>` : "");
}

// ---------------------------------------------------------------- ask
ACT.newExercise = () => { L.own = null; L.note = ""; L.name = PICK.q || ""; online() ? askSheet() : quickSheet(); };
function askSheet() {
  const mine = L.own && ex(L.own);
  sheet(mine ? "Have Coach look it up" : "New exercise", `<div id="liftask">${field("nxn", "Name", L.name, "e.g. Belt Squat")}
    ${field("nxnote", "Anything that helps Coach find it (optional)", L.note, "e.g. a machine, plates on the front")}
    <p class="small muted mt">Coach searches the web, writes up the muscles and how to do it, and shows you first. Say yes and it's on everyone's list. Takes up to a minute and uses 1 of your Coach questions.</p>
    <div class="acts">${mine ? `<button class="tp-btn tp-ghost" data-close>Not now</button>` : `<button class="tp-btn tp-ghost" data-act="liftQuick">Just for me</button>`}<button class="tp-btn" data-act="liftLook">Ask Coach</button></div></div>`);
}
const keepTyped = () => { if (isUp("nxn")) L.name = val("nxn"); if (isUp("nxnote")) L.note = val("nxnote"); };
ACT.liftLook = async () => {
  keepTyped();
  if (!L.name) return toast("Give it a name");
  if (L.busy) return toast("Coach is still on the last one");
  const n = ++L.n, name = L.name, own = L.own;
  L.busy = true; L.r = null;
  sheet("Coach is looking it up", `<div id="liftbusy" class="liftbusy"><span class="bspin"></span><b>${esc(name)}</b><p class="small muted">Searching the web and writing it up. This can take a minute. You can close this and keep training: it will be waiting under Add an exercise.</p></div>`);
  let j;
  try { j = await coach({ action: "lift_lookup", name, note: L.note, exercise: own }); }
  catch (e) { j = { ok: false, error: "Could not reach Coach. Check your connection." }; }
  L.busy = false;
  if (n !== L.n) return;
  const watching = isUp("liftbusy");
  if (!j || !j.ok) { if (watching) askSheet(); return toast((j && j.error) || "Coach could not look that up. Try again."); }
  L.r = Object.assign({ typed: name, own }, j);
  if (watching) showResult(); else { toast(`${name} is ready to check, under Add an exercise`); if (isUp("exlist")) drawPicker(); }
};

// ---------------------------------------------------------------- check it
/** A row at the top of the picker while a finished write-up is waiting. */
export function liftWaiting() {
  return L.r ? `<button type="button" class="tp-btn tp-sm mt" data-act="liftShow">${icon("spark")} Coach wrote up ${esc(L.r.typed)}. Check it</button>` : L.busy ? `<p class="small muted mt">Coach is looking up ${esc(L.name)}…</p>` : "";
}
ACT.liftShow = () => { document.querySelectorAll(".toast").forEach((t) => t.remove()); if (L.r) showResult(); };
function showResult() {
  const r = L.r, l = r.lift, same = r.same;
  if (!l) {   // already there by that name: nothing to write up
    return sheet("Already on the list", `<p>Everyone already has this one, as <b>${esc(same.name)}</b>.</p>
      <div class="acts"><button class="tp-btn tp-ghost" data-act="liftBack">Mine is different</button><button class="tp-btn" data-act="liftUse" data-id="${esc(same.id)}">Use it</button></div>`);
  }
  const log = r.own ? ex(r.own) : l;   // your own lift keeps being logged the way your sets were
  const e = { muscles: l.primary, secondary: l.secondary, equipment: l.equipment, steps: l.steps, tips: l.tips, sources: l.sources };
  sheet(r.own ? "Check the write-up" : "Check it, then add it", `<div id="liftcheck">
    ${same ? `<div class="glass pad liftsame"><b>This looks like ${esc(same.name)}</b><p class="small muted">${r.own ? "That one is already on everyone's list. You can keep yours, with this write-up filled in, and your history stays with it." : "That one is already on everyone's list, with the same movement and equipment."}</p>${r.own ? "" : `<button class="tp-btn tp-sm mt" data-act="liftUse" data-id="${esc(same.id)}">Use ${esc(same.name)}</button>`}</div>` : ""}
    ${field("liftname", "Name", r.own ? ex(r.own).name : l.name)}
    ${l.unsure ? `<p class="small warnt mt">Coach wasn't sure: ${esc(l.unsure)}</p>` : ""}
    <div class="mt">${liftFacts(e)}<div class="kv"><span>Logged as</span><b>${log.load_type === "bodyweight" ? "body weight" : "weight"} and ${log.measure}${l.unilateral ? ", one side at a time" : ""}</b></div></div>
    <div class="mt">${liftSteps(e)}</div>
    <p class="small muted mt">Coach is an AI and can be wrong. Give it a read before it goes on everyone's list.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-act="liftBack">Not right</button>${r.own && same ? `<button class="tp-btn" data-act="liftKeep">Fill in mine</button>` : `<button class="tp-btn" data-act="liftAdd">Add for everyone</button>`}</div>
    ${r.own && !same ? `<button type="button" class="linkbtn mt" data-act="liftKeep">Keep it just mine, with this write-up</button>` : ""}</div>`);
}
ACT.liftBack = () => { const r = L.r; L.r = null; L.name = r ? r.typed : L.name; L.own = r ? r.own : L.own; askSheet(); };
const take = (id) => { (ACT[PICK.act] || (() => { closeSheet(); render(); }))({ id }); };
ACT.liftUse = (d) => { L.r = null; take(d.id); };

// ---------------------------------------------------------------- add it
ACT.liftAdd = async (d, el) => {
  const r = L.r, name = val("liftname");
  if (!r || L.busy) return;
  if (!name) return toast("Give it a name");
  L.busy = true; if (el) el.disabled = true;
  let j;
  try { j = await coach({ action: "lift_add", draft: r.draft, name }); }
  catch (e) { j = { ok: false, error: "Could not reach the server. Check your connection." }; }
  L.busy = false;
  if (!j || !j.ok) { if (el) el.disabled = false; return toast((j && j.error) || "It could not be added. Try again."); }
  const row = sharedRow(j.exercise);
  S.shared = S.shared.filter((x) => x.id !== row.id).concat(row);
  S.exercises = S.exercises.filter((x) => x.id !== row.id);   // your own copy became the shared one: same id, same history
  save(); L.r = null;
  toast(`${row.name} is on everyone's list`);
  if (r.own) { render(); openHowTo(row.id); } else take(row.id);
};
// Your own lift, still private, now with muscles and steps.
ACT.liftKeep = () => {
  const r = L.r, x = r && S.exercises.find((e) => e.id === r.own); if (!x) return;
  const l = r.lift;
  Object.assign(x, { name: val("liftname") || x.name, equipment: l.equipment, mechanic: l.mechanic, region: l.region, primary_muscles: l.primary, muscles: l.primary, secondary_muscles: l.secondary, secondary: l.secondary, instructions: l.steps, tips: l.tips, sources: l.sources, unilateral: l.unilateral });
  touch(x); L.r = null; toast("Saved to your lift"); render(); openHowTo(x.id);
};

// ---------------------------------------------------------------- the info sheet's extra line
/** Under a lift's write-up: have Coach fill in your own lift, or take a shared one off the list. */
export function liftFooter(e) {
  if (S.exercises.some((x) => x.id === e.id)) return online() ? `<div class="glass pad mt"><b>Only you have this one</b><p class="small muted">Coach can look it up, write how to do it, and put it on everyone's list. Your sets stay with it.</p><button class="tp-btn tp-sm mt" data-act="liftMine" data-id="${esc(e.id)}">Have Coach look it up</button></div>` : "";
  if (e.src !== "coach") return "";
  if (L.owner === null && online() && e.added_by !== CLOUD.uid()) { L.owner = false; coach({ action: "status" }).then((j) => { L.owner = !!(j && j.owner); const el = document.getElementById("liftoff"); if (el && L.owner) el.innerHTML = offBtn(e); }).catch(() => { L.owner = null; }); }
  return `<p class="small muted mt">Written up by Coach from the pages above.${e.retired ? " No longer on the list." : ""}</p><div id="liftoff">${!e.retired && online() && (e.added_by === CLOUD.uid() || L.owner) ? offBtn(e) : ""}</div>`;
}
const offBtn = (e) => (e.retired ? "" : `<button type="button" class="linkbtn" data-act="liftOff" data-id="${esc(e.id)}">Take it off everyone's list</button>`);
ACT.liftMine = (d) => { L.own = d.id; L.name = ex(d.id).name; L.note = ""; PICK.act = ""; askSheet(); };
ACT.liftOff = (d) => sheet("Take it off the list?", `<p>Nobody will see <b>${esc(ex(d.id).name)}</b> when they pick a lift. Plans and sets that already use it keep its name.</p>
  <div class="acts"><button class="tp-btn tp-ghost" data-close>Keep it</button><button class="tp-btn tp-danger" data-act="liftOffDo" data-id="${esc(d.id)}">Take it off</button></div>`);
ACT.liftOffDo = async (d) => {
  let j; try { j = await coach({ action: "lift_remove", exercise: d.id }); } catch (e) { j = null; }
  if (!j || !j.ok) return toast((j && j.error) || "Could not reach the server. Check your connection.");
  const x = S.shared.find((s) => s.id === d.id); if (x) x.retired = true;
  save(); closeSheet(); render(); toast("Off the list");
};

// ---------------------------------------------------------------- the quick way: just a name, just for you
ACT.liftQuick = () => { keepTyped(); quickSheet(); };
function quickSheet() {
  sheet("New exercise", `${field("nxn", "Name", L.name, "e.g. Belt Squat")}
    <label class="tp-label">Body area</label><div class="seg" id="nxr">${[["upper", "Upper"], ["lower", "Lower"], ["core", "Core"]].map(([v, l], i) => `<button type="button" data-v="${v}" class="${i ? "" : "on"}">${l}</button>`).join("")}</div>
    <label class="tp-label">Loaded with</label><div class="seg" id="nxl"><button type="button" data-v="external" class="on">Weight</button><button type="button" data-v="bodyweight">Bodyweight</button></div>
    <p class="small muted mt">Only you will see it, with no write-up. ${online() ? "Coach can look it up later, from its info sheet." : "Sign in and Coach can look it up and add it for everyone."}</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="newExerciseSave">Save</button></div>`);
}
ACT.newExerciseSave = () => {
  const name = val("nxn");
  if (!name) return toast("Give it a name");
  const pickv = (id) => document.querySelector(`#${id} .on`).getAttribute("data-v");
  const e = touch({ id: "u_" + uid().replace(/-/g, "").slice(0, 16), name, domain: "strength", equipment: "other", primary_muscles: [], muscles: [], secondary: [], region: pickv("nxr"), load_type: pickv("nxl"), measure: "reps" });
  S.exercises.push(e); save();
  take(e.id);
};
