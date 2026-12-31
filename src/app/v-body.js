// Body: a 3D model you can turn and tap. Muscles are coloured from your log, the organ systems from
// your week, and the shape from your measurements. Everything is worked out on this phone.
import { S, ex, nice, ago, easyWeeks, unit, isKg, touch, touchMe, ymd } from "./store.js";
import { openScan } from "./v-bodyscan.js";
import { ACT, CHG, VIEWS, AFTER, R, go, render, backTop, sect, pill, icon, esc, sheet, closeSheet, toast, pinPage, field, numVal, TP } from "./ui.js";
import { loadAtlas, BodyView, supported } from "./body3d.js";
import { bodyStatus, systemStatus, nextStep, STATUS, GROW_MIN, GROW_GOOD, GROW_HIGH, REBUILD_HOURS } from "../engine/body.mjs";
import { scalesFor, fit, isReference, referenceTape, CM_PER_IN } from "../engine/bodyfit.mjs";
import { MUSCLE, SUPPORT, BONE, BONE_LOAD, ORGAN, SYSTEMS, SOURCES, UNIT_OF } from "./body-words.js";
import SCAN_REF from "../data/scan-ref.json";

TP.icons.body = '<circle cx="12" cy="4.5" r="2.2"/><path d="M7 9.5c2.5-1.3 7.5-1.3 10 0M9 9v6l-1 6M15 9v6l1 6M9 15h6"/>';
TP.icons.turn = '<path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.7L4 15.5"/><path d="M4 20v-4.5h4.5"/>';
TP.icons.expand = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';

const ATLAS_URL = "assets/body/atlas-1.bin";
const B = { layer: "muscle", lens: "progress", sel: null, filter: null, atlas: null, view: null, canvas: null, state: "idle", error: "", fitKey: null, data: null, big: false };
export { B as BODY };

const COL = { growing: "#36d399", steady: "#5aa9ff", stalled: "#ffb648", over: "#ff5f5f", low: "#b592ff", fading: "#7d8aa0", starting: "#7cc0ff", none: "#565d6b" };
const FRESH = { rebuilding: ["Rebuilding", "#ff8a4c"], ready: ["Ready", "#36d399"], rested: ["Rested", "#5aa9ff"], fading: ["Fading", "#7d8aa0"], none: ["No data", "#565d6b"] };
const PLAIN = { muscle: "#a8524b", support: "#6f5d62", tendon: "#d9d4c8", bone: "#d8d0bd", boneLoaded: "#f0c98a", skin: "#8894a8" };
const ORG_COL = { brain: "#d9b7ae", heart: "#c8424a", arteries: "#c93a40", lungs: "#d99aa4", diaphragm: "#a85a52", liver: "#8f3d2f", stomach: "#d6a47c", gut: "#c98f84", pancreas: "#d9b26a", spleen: "#7a3f55", kidneys: "#9a4f3f", adrenals: "#d9a441", bladder: "#d8c27a" };
const LEVEL = { good: ["On target", "ok"], some: ["Part way", "plain"], low: ["Low", "warn"], none: ["No data", "plain"] };
const BACK = new Set(["delt_rear", "traps_upper", "traps_mid", "lats", "triceps", "erectors", "glutes", "hams", "calves"]);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hm = (min) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

// ---------------------------------------------------------------- what the log says
function read() {
  const acts = S.activities.filter((a) => !a.open), now = Date.now();
  const st = bodyStatus({ activities: acts, exerciseOf: ex, health: S.health, easy: easyWeeks(), now });
  const age = S.me.birth_year ? new Date().getFullYear() - S.me.birth_year : null;
  return { st, sys: systemStatus({ activities: acts, health: S.health, now, age }) };
}
/** One line for the Progress page. */
export function bodySummary() {
  const { st } = read();
  if (!st.sessions) return "A 3D model of your muscles, coloured from your log";
  const bits = ["over", "stalled", "low", "growing", "steady"].filter((k) => st.count[k]).map((k) => `${st.count[k]} ${STATUS[k].label.toLowerCase()}`);
  return bits.slice(0, 3).join(" · ") || "Tap to open your model";
}

// ---------------------------------------------------------------- your measurements
const lenUnit = () => (isKg() ? "cm" : "in");
const toCm = (v, u) => (u === "in" ? v * CM_PER_IN : v);
const fromCm = (cm) => (isKg() ? cm : cm / CM_PER_IN);
const TAPE = [["shoulders", "Shoulders, around"], ["chest", "Chest"], ["waist", "Waist"], ["hips", "Hips"], ["arm", "Upper arm"], ["thigh", "Thigh"], ["calf", "Calf"], ["neck", "Neck"]];
function latest(kind) { return S.body.filter((b) => b.kind === kind).sort((a, b) => b.measured_on.localeCompare(a.measured_on))[0] || null; }
function measures() {
  const w = latest("weight"), tape = {}, when = {};
  for (const [k] of TAPE) { const r = latest(k); if (r) { tape[k] = toCm(+r.value, r.unit); when[k] = r.measured_on; } }
  const scan = S.me.settings.bodyscan || null;
  return { heightCm: S.me.height_cm || null, weightKg: w ? (w.unit === "lb" ? +w.value * 0.45359237 : +w.value) : null, weight: w, tape, when, scan };
}
const fitOn = () => S.me.settings.body_fit !== false;
// A photo scan is compared with the model's own outline as the same scanner reads it (tools/body/calibrate-scan.mjs).
const refHead = () => Object.assign({}, B.atlas.head, { photo: SCAN_REF });
function applyFit() {
  if (!B.view || !B.atlas) return;
  const m = measures(), { scales } = scalesFor(refHead(), fitOn() ? m : {}), key = JSON.stringify(scales);
  if (key === B.fitKey) return;
  B.fitKey = key;
  if (isReference(scales)) B.view.setShape(new Float32Array(B.atlas.pos), new Int8Array(B.atlas.na));
  else { const o = fit(B.atlas, scales); B.view.setShape(o.pos, o.na); }
}

// ---------------------------------------------------------------- the model on the page
const gid = (key) => { const g = B.atlas && B.atlas.groups.find((x) => x.key === key); return g ? g.id : -1; };
function boneLoad(st, key) { return (BONE_LOAD[key] || []).reduce((n, u) => n + (st.units[u] ? st.units[u].sets7 : 0), 0); }
function paint() {
  const v = B.view, d = B.data; if (!v || !d) return;
  const rows = [], logged = d.st.sessions > 0;
  let pulse = false;
  for (const g of B.atlas.groups) {
    let c = PLAIN.skin, glow = 0, dim = 0;
    if (g.layer === 1) {
      const u = d.st.units[UNIT_OF[g.key] || g.key];
      if (g.key === "tendon") c = PLAIN.tendon;
      else if (!u) c = PLAIN.support;
      else if (!logged) c = PLAIN.muscle;
      else if (B.lens === "recovery") { c = FRESH[u.fresh][1]; if (u.fresh === "rebuilding") glow = 0.55; }
      else { c = COL[u.status]; if (u.status === "over") glow = 0.7; }
      if (B.filter && (!u || (B.lens === "recovery" ? u.fresh : u.status) !== B.filter)) dim = g.key === "tendon" ? 0 : 1;
    } else if (g.layer === 2) c = B.layer === "bone" && boneLoad(d.st, g.key) >= 20 ? PLAIN.boneLoaded : PLAIN.bone;
    else if (g.layer === 3) { c = ORG_COL[g.key] || "#b08a80"; const sys = ORGAN[g.key] && ORGAN[g.key][1], lv = sys && systemLevel(d.sys, sys); if (lv === "good") glow = 0.3; }
    if (glow) pulse = true;
    rows.push([g.id, ...hex(c), glow, dim, true]);
  }
  v.setPalette(rows);
  v.layers({ muscle: B.layer === "muscle", bone: B.layer === "muscle" || B.layer === "bone", organ: B.layer === "organ", skin: B.layer === "shape" ? "solid" : "ghost" });
  v.select(selIds());
  v.pulse(pulse && B.layer !== "shape");
}
function selIds() {
  if (!B.sel || !B.atlas) return null;
  if (B.sel.startsWith("sys:")) { const s = SYSTEMS.find((x) => x[0] === B.sel.slice(4)); return s ? s[2].map(gid) : null; }
  const ids = [gid(B.sel)];
  for (const [k, u] of Object.entries(UNIT_OF)) if (u === B.sel) ids.push(gid(k));
  return ids;
}
// The "drag to turn" hint goes away for good the first time the model is turned, tapped or picked from.
let hinted = false;
function hideHint() {
  if (hinted) return; hinted = true;
  try { localStorage.setItem("spotter.bodyhint", "1"); } catch (e) { /* fine */ }
  const el = document.querySelector(".bhint"); if (el) el.remove();
}
function onPick(g) {
  hideHint();
  if (g < 0) { if (B.sel) { B.sel = null; render(); } return; }
  const grp = B.atlas.groups.find((x) => x.id === g);
  if (!grp || grp.layer === 0) return;
  const key = UNIT_OF[grp.key] || grp.key;
  B.sel = B.sel === key ? null : key;
  render();
}
function mount() {
  const stage = document.getElementById("bodystage");
  if (!stage) return;
  if (B.state === "none") return;   // drawing failed: stay with the message until Try again (bodyRetry)
  if (!supported()) { if (B.state !== "none") { B.state = "none"; render(); } return; }
  if (!B.atlas) {
    if (B.state !== "loading" && B.state !== "error") {
      B.state = "loading";
      loadAtlas(ATLAS_URL).then((a) => { B.atlas = a; B.state = "ready"; if (R.name === "body") render(); })
        .catch((e) => { B.state = "error"; B.error = (e && e.message) || "The model could not be loaded."; if (R.name === "body") render(); });
    }
    return;
  }
  if (!B.canvas) { B.canvas = document.createElement("canvas"); B.canvas.className = "bcanvas"; B.canvas.setAttribute("role", "img"); B.canvas.setAttribute("aria-label", "3D body model. Drag to turn it, pinch to zoom, tap a part to read about it."); }
  stage.insertBefore(B.canvas, stage.firstChild);
  if (!B.view) {
    try { B.view = new BodyView(B.canvas, B.atlas, { onPick, onMove: hideHint }); }
    catch (e) { B.state = "none"; B.view = null; B.canvas = null; render(); return; }
    B.view.still = still(); B.fitKey = null;
    if (!B.view.still) { B.view.cam.yaw = 0.9; B.view.glide({ yaw: -0.42 }, 900); }
  }
  // the slow pulse stops while the model is scrolled out of sight
  if (B.watch) B.watch.disconnect();
  if (typeof IntersectionObserver !== "undefined") { B.watch = new IntersectionObserver((es) => { if (!B.view) return; B.view.onScreen = es[es.length - 1].isIntersecting; if (B.view.onScreen) B.view.invalidate(); }); B.watch.observe(stage); }
  B.view.freeTilt = B.big;
  B.view.pad = { top: B.big ? 82 : 60, bottom: B.big ? 76 : 64 };
  B.view.resize(); applyFit(); paint();
}
function unmount() { if (B.watch) { B.watch.disconnect(); B.watch = null; } if (B.view) { B.view.destroy(); B.view = null; B.canvas = null; B.fitKey = null; } B.big = false; pinPage(false, true); }
AFTER.push((name) => (name === "body" ? mount() : unmount()));
addEventListener("resize", () => { if (B.view && R.name === "body") B.view.resize(); });
document.addEventListener("visibilitychange", () => { if (B.view && !document.hidden) B.view.invalidate(); });

// ---------------------------------------------------------------- the screen
function systemLevel(sys, key) {
  return key === "heart" ? sys.cardio.level : key === "lungs" ? (sys.cardio.hard >= 20 ? "good" : sys.cardio.hard > 0 ? "some" : sys.cardio.easy > 0 ? "low" : "none")
    : key === "brain" ? sys.sleep.level : key === "fuel" ? sys.steps.level : key === "fluids" ? (sys.heat.sessions ? "some" : "none") : key === "stress" ? (sys.recovery.poor ? "low" : sys.recovery.sleep != null || sys.recovery.readiness != null ? "good" : "none") : "none";
}
const dot = (c) => `<i class="bdot" style="background:${c}"></i>`;
const tag = (text, c) => `<span class="btag" style="--c:${c}">${esc(text)}</span>`;
function stage() {
  const hint = (() => { try { return !localStorage.getItem("spotter.bodyhint"); } catch (e) { return false; } })();
  const layers = [["muscle", "Muscles"], ["bone", "Skeleton"], ["organ", "Organs"], ["shape", "Shape"]];
  let over = "";
  if (B.state === "loading" || B.state === "idle") over = `<div class="bmsg"><span class="bspin"></span>Loading the model</div>`;
  else if (B.state === "error") over = `<div class="bmsg"><b>The model did not load.</b><span>${esc(B.error)}</span><button class="tp-btn" data-act="bodyRetry">Try again</button></div>`;
  else if (B.state === "none") over = `<div class="bmsg"><b>This browser cannot draw the 3D model.</b><span>Everything below still works.</span>${supported() ? `<button class="tp-btn" data-act="bodyRetry">Try again</button>` : ""}</div>`;
  return `<div class="bstage${B.big ? " big" : ""}" id="bodystage" data-underpill>
    <div class="bctl tl" role="group" aria-label="What to show">${layers.map(([k, l]) => `<button type="button" class="${B.layer === k ? "on" : ""}" data-act="bodyLayer" data-v="${k}" aria-pressed="${B.layer === k}">${l}</button>`).join("")}</div>
    <div class="bctl br"><button type="button" class="ic" data-act="bodyTurn" aria-label="Turn to the other side">${icon("turn")}</button><button type="button" class="ic" data-act="bodyBig" aria-label="${B.big ? "Back to the page" : "Fill the screen"}">${icon(B.big ? "close" : "expand")}</button></div>
    ${B.layer === "muscle" ? `<div class="bctl bl" role="group" aria-label="Colour by"><button type="button" class="${B.lens === "progress" ? "on" : ""}" data-act="bodyLens" data-v="progress" aria-pressed="${B.lens === "progress"}">Progress</button><button type="button" class="${B.lens === "recovery" ? "on" : ""}" data-act="bodyLens" data-v="recovery" aria-pressed="${B.lens === "recovery"}">Recovery</button></div>` : ""}
    ${hint && B.state === "ready" ? `<div class="bhint">Drag to turn · pinch to zoom · tap a part</div>` : ""}
    ${over}</div>`;
}
function legend(d) {
  if (B.layer !== "muscle" || !d.st.sessions) return "";
  const rec = B.lens === "recovery", keys = rec ? ["rebuilding", "ready", "rested", "fading"] : ["over", "stalled", "low", "fading", "growing", "steady", "starting"];
  const n = {}; for (const k of d.st.order) { const u = d.st.units[k], s = rec ? u.fresh : u.status; n[s] = (n[s] || 0) + 1; }
  const chips = keys.filter((k) => n[k]).map((k) => `<button type="button" class="blg${B.filter === k ? " on" : ""}" data-act="bodyFilter" data-v="${k}" aria-pressed="${B.filter === k}">${dot(rec ? FRESH[k][1] : COL[k])}${esc(rec ? FRESH[k][0] : STATUS[k].label)} <b>${n[k]}</b></button>`).join("");
  return chips ? `<div class="blegend">${chips}</div>` : "";
}
function headline(d) {
  const st = d.st;
  if (B.lens === "recovery" && st.sessions) {
    const of = (f) => st.order.filter((k) => st.units[k].fresh === f).map((k) => st.units[k].label.toLowerCase()), busy = of("rebuilding"), ready = of("ready").concat(of("rested"));
    const few = (a) => (a.length <= 4 ? a.join(", ") : `${a.slice(0, 4).join(", ")} and ${a.length - 4} more`);
    return (busy.length ? `<b>Rebuilding:</b> ${esc(few(busy))}. ` : `Nothing is still rebuilding. `) + (ready.length ? `<b>Ready to train:</b> ${esc(few(ready))}.` : "") + (st.recovery.poor ? ` Recovery is short (${esc(st.recovery.reasons.join(", "))}), so the rebuilding window is stretched to 48 hours.` : "");
  }
  if (!st.sessions) return `Log a lifting session and each muscle lights up here by how it is doing. Until then this is the plain anatomy: turn it, zoom in, tap anything.`;
  if (st.sessions < 3) return `Early days. Two weeks of sessions is enough to start reading trends.`;
  const names = (s) => st.order.filter((k) => st.units[k].status === s).map((k) => st.units[k].label.toLowerCase());
  const list = (a) => (a.length <= 3 ? a.join(", ") : `${a.slice(0, 3).join(", ")} and ${a.length - 3} more`);
  const out = [];
  if (st.deload) out.push(`Easy week: the model is reading the weeks before it.`);
  for (const [s, label] of [["over", "Overreaching"], ["stalled", "Stalled"], ["low", "Under-dosed"], ["fading", "Fading"]]) { const a = names(s); if (a.length) out.push(`<b>${label}:</b> ${esc(list(a))}.`); }
  const g = names("growing");
  if (g.length) out.push(`<b>Growing:</b> ${esc(list(g))}.`);
  if (out.length === (st.deload ? 1 : 0)) out.push(`Everything you train is holding.`);
  if (st.recovery.poor) out.push(`Recovery is short: ${esc(st.recovery.reasons.join(", "))}.`);
  return out.join(" ");
}
function setsBar(u) {
  const max = 25, pct = (v) => Math.min(100, (v / max) * 100);
  return `<div class="bsets"><div class="bsl"><b>${u.typical}</b> sets a week, last 4 weeks<span>${u.sets7} in the last 7 days</span></div>
    <div class="bsbar" role="img" aria-label="${u.typical} sets a week. Growth usually takes ${GROW_MIN} or more; ${GROW_GOOD} to ${GROW_HIGH} is the productive range."><i style="width:${pct(u.typical)}%"></i><em style="left:${pct(GROW_MIN)}%"></em><em style="left:${pct(GROW_GOOD)}%"></em><em style="left:${pct(GROW_HIGH)}%"></em></div>
    <div class="bsk"><span style="left:${pct(GROW_MIN)}%">${GROW_MIN}</span><span style="left:${pct(GROW_GOOD)}%">${GROW_GOOD}</span><span style="left:${pct(GROW_HIGH)}%">${GROW_HIGH}</span></div></div>`;
}
const TREND = { up: ["Up", "ok"], stalled: ["Stalled", "warn"], down: ["Down", "bad"], flat: ["Level", "plain"], new: ["New", "plain"] };
const closeBtn = `<button type="button" class="bx" data-act="bodyClear" aria-label="Close">${icon("close")}</button>`;
function detail(d) {
  const k = B.sel; if (!k) return "";
  const u = d.st.units[k];
  if (u) {
    const rec = B.lens === "recovery", c = rec ? FRESH[u.fresh][1] : COL[u.status], label = rec ? FRESH[u.fresh][0] : STATUS[u.status].label, info = MUSCLE[k] || ["", ""];
    const last = u.daysSince == null ? "Not yet" : u.hours < 24 ? (u.hours < 1 ? "Just now" : `${u.hours} hours ago`) : u.daysSince === 1 ? "Yesterday" : `${u.daysSince} days ago`;
    const fresh = u.fresh === "rebuilding" ? `Trained ${u.hours < 1 ? "just now" : u.hours + " hours ago"} (${u.lastSets} sets). Muscle building runs high for about ${d.st.recovery.poor ? 48 : REBUILD_HOURS} hours after a session${d.st.recovery.poor ? ", longer on short sleep" : ""}.`
      : u.fresh === "ready" ? `Last trained ${last.toLowerCase()}. Past the rebuilding window: ready to train again.` : u.fresh === "rested" ? `Last trained ${last.toLowerCase()}. Fully rested.` : u.fresh === "fading" ? `Last trained ${last.toLowerCase()}.` : `Nothing logged for it yet.`;
    return `<div class="glass pad bsel" id="bodysel"><div class="bselh">${dot(c)}<b>${esc(u.label)}</b>${tag(label, c)}${closeBtn}</div>
      <p class="bwhy">${esc(rec ? fresh : u.why.join(" "))}</p>
      ${u.status === "none" ? "" : setsBar(u)}
      ${rec ? "" : `<div class="bnext">${icon("spark")}<span>${esc(nextStep(u, d.st.recovery))}</span></div>`}
      ${u.status === "none" ? "" : `<div class="kv"><span>Last trained</span><b>${esc(last)}</b></div><div class="kv"><span>Days a week it gets worked</span><b>${u.perWeek}</b></div>`}
      ${u.lifts.length ? `<div class="blifts">${u.lifts.map((L) => { const bw = ex(L.id).load_type === "bodyweight", t = TREND[L.trend] || TREND.new; return `<div class="kv"><span>${esc(L.name)}</span><b>${L.best == null ? "" : bw ? `${L.best} reps ` : `${L.best} ${esc(unit())} `}${pill(t[0], t[1])}</b></div>`; }).join("")}</div><p class="small muted">Best set per session as estimated one-rep max, or reps for bodyweight lifts.</p>` : ""}
      <p class="small muted babout">${esc(info[0])}${info[1] ? ` <b>Trains it:</b> ${esc(info[1])}` : ""}</p>
      <button type="button" class="tp-btn tp-ghost tp-block" data-act="bodyHow">How this is worked out</button></div>`;
  }
  if (SUPPORT[k]) { const s = SUPPORT[k]; return `<div class="glass pad bsel" id="bodysel"><div class="bselh">${dot(k === "tendon" ? PLAIN.tendon : PLAIN.support)}<b>${esc(s[0])}</b>${closeBtn}</div><p class="bwhy">${esc(s[1])}${s[2] ? " " + esc(s[2]) : ""}</p><p class="small muted">Shown for the anatomy. Your log does not track it on its own, so it is not coloured.</p></div>`; }
  if (BONE[k]) {
    const b = BONE[k], load = boneLoad(d.st, k), lv = !d.st.sessions ? "" : load >= 20 ? "Well loaded this week" : load >= 6 ? "Some load this week" : "Little load this week";
    return `<div class="glass pad bsel" id="bodysel"><div class="bselh">${dot(load >= 20 ? PLAIN.boneLoaded : PLAIN.bone)}<b>${esc(b[0])}</b>${closeBtn}</div><p class="bwhy">${esc(b[1])}</p>
      ${lv && BONE_LOAD[k].length ? `<div class="kv"><span>${lv}</span><b>${Math.round(load)} sets through it</b></div>` : ""}
      <p class="small muted">Bone answers to load. Heavy lifting twice a week raised spine bone density in the LIFTMOR trial (Watson 2018). <button type="button" class="blink" data-act="bodyHow">Sources</button></p></div>`;
  }
  const sysKey = k.startsWith("sys:") ? k.slice(4) : ORGAN[k] && ORGAN[k][1];
  if (k.startsWith("sys:") || ORGAN[k]) {
    const o = ORGAN[k], sys = SYSTEMS.find((x) => x[0] === sysKey), title = o ? o[0] : sys[1];
    return `<div class="glass pad bsel" id="bodysel"><div class="bselh">${dot(o ? ORG_COL[k] : ORG_COL[sys[2][0]])}<b>${esc(title)}</b>${sysKey ? pill(...LEVEL[systemLevel(d.sys, sysKey)]) : ""}${closeBtn}</div>
      ${o ? `<p class="bwhy">${esc(o[2])}</p>` : ""}${sysKey ? systemBody(d.sys, sysKey) : ""}
      <p class="small muted">A reading of your week against public health targets. Not a medical check. <button type="button" class="blink" data-act="bodyHow">Sources</button></p></div>`;
  }
  return "";
}
function systemBody(s, key) {
  const kv = (a, b) => `<div class="kv"><span>${a}</span><b>${b}</b></div>`;
  if (key === "heart") return kv("Cardio, last 7 days", `${s.cardio.easy} easy + ${s.cardio.hard} hard min`) + kv("Against the weekly floor", `${Math.min(999, s.cardio.points)} of 150`) + (s.steps.avg ? kv("Steps a day", s.steps.avg.toLocaleString()) : "") + (s.restingHr ? kv("Resting heart rate", `${s.restingHr} bpm`) : "") + (s.heat.sessions ? kv("Sauna and heat", `${s.heat.sessions} this week, ${s.heat.minutes} min`) : "") +
    `<p class="bwhy">The target is 150 minutes a week of moderate cardio, and a hard minute counts as two. ${s.cardio.points >= 150 ? "You are there." : s.cardio.points ? `${150 - s.cardio.points} to go this week.` : "Log some cardio and it counts here."} Cardio alongside lifting does not hold back muscle size.</p>`;
  if (key === "lungs") return kv("Hard minutes, last 7 days", `${s.cardio.hard}`) + kv("Easy minutes", `${s.cardio.easy}`) + `<p class="bwhy">Zone 3 and up is where breathing is pushed. About a fifth of your cardio hard and the rest easy is the usual mix.</p>`;
  const over = (n, one, many) => (n >= 7 ? "last 7 " + many : n === 1 ? "1 " + one + " logged this week" : n + " " + many + " logged this week");
  if (key === "brain") return (s.sleep.minutes ? kv(`Sleep, ${over(s.sleep.nights, "night", "nights")}`, hm(s.sleep.minutes)) : kv("Sleep", "Not logged")) + (s.recovery.readiness ? kv("Readiness", String(s.recovery.readiness)) : "") +
    `<p class="bwhy">Adults do best on 7 hours or more. ${s.sleep.minutes ? (s.sleep.minutes >= 420 ? "You are getting it." : `You are ${hm(420 - s.sleep.minutes)} short a night.`) : "Log sleep, or link a ring, and it shows here."} One night without sleep cut muscle building by 18 percent in one study.</p>`;
  if (key === "fuel") return (s.steps.avg ? kv(`Steps a day, ${over(s.steps.days, "day", "days")}`, s.steps.avg.toLocaleString()) : kv("Steps", "Not logged")) + kv("Where the benefit levels off", `about ${s.steps.goal.toLocaleString()} to ${(s.steps.goal + 2000).toLocaleString()}`) +
    `<p class="bwhy">Walking is the easy win for how the body handles fuel. ${s.steps.avg ? (s.steps.avg >= s.steps.goal ? "You are in the range where most of the benefit is." : `${(s.steps.goal - s.steps.avg).toLocaleString()} more a day gets you there.`) : ""}</p>`;
  if (key === "fluids") return kv("Heat sessions, last 7 days", s.heat.sessions ? `${s.heat.sessions}, ${s.heat.minutes} min` : "None") + (s.heat.cold ? kv("Cold sessions", String(s.heat.cold)) : "") + `<p class="bwhy">${s.heat.sessions ? "Heat costs you sweat. Drink it back before the next session." : "After a sauna or a long sweaty session, drink back what you lost."}</p>`;
  if (key === "stress") return (s.recovery.sleep ? kv("Sleep, last 7 nights", hm(s.recovery.sleep)) : "") + (s.recovery.readiness ? kv("Readiness", String(s.recovery.readiness)) : "") + `<p class="bwhy">${s.recovery.poor ? `Flagged this week: ${esc(s.recovery.reasons.join(", "))}. Hard training on top of that is when lifts stall.` : "Nothing flagged this week."} In one study a single night without sleep raised cortisol by 21 percent.</p>`;
  return "";
}

function muscleList(d) {
  const st = d.st, rec = B.lens === "recovery";
  if (!st.sessions) return "";
  const keys = st.order.filter((k) => !B.filter || (rec ? st.units[k].fresh : st.units[k].status) === B.filter);
  return sect(B.filter ? (rec ? FRESH[B.filter][0] : STATUS[B.filter].label) : "Every muscle", B.filter ? `<button data-act="bodyFilter" data-v="${B.filter}">Show all</button>` : "") + `<div class="glass blist">` + keys.map((k) => {
    const u = st.units[k], c = rec ? FRESH[u.fresh][1] : COL[u.status], label = rec ? FRESH[u.fresh][0] : STATUS[u.status].label;
    const sub = u.status === "none" ? "Nothing logged" : rec ? (u.daysSince == null ? "" : u.hours < 24 ? `${u.hours} hours ago` : u.daysSince === 1 ? "Yesterday" : `${u.daysSince} days ago`) : `${u.typical} sets a week`;
    return `<button class="tp-row${B.sel === k ? " on" : ""}" data-act="bodyPick" data-k="${k}"><span class="tp-tile bt">${dot(c)}</span><span class="tp-t"><b>${esc(u.label)}</b><span>${esc(sub)}</span></span>${tag(label, c)}</button>`;
  }).join("") + `</div>`;
}
function systemsList(d) {
  return sect("Your systems this week") + `<div class="glass blist">` + SYSTEMS.map(([key, title, organs]) => {
    const lv = systemLevel(d.sys, key), s = d.sys;
    const sub = key === "heart" ? `${Math.min(999, s.cardio.points)} of 150 cardio minutes` : key === "lungs" ? `${s.cardio.hard} hard minutes` : key === "brain" ? (s.sleep.minutes ? `${hm(s.sleep.minutes)} a night` : "Sleep not logged") : key === "fuel" ? (s.steps.avg ? `${s.steps.avg.toLocaleString()} steps a day` : "Steps not logged") : key === "fluids" ? (s.heat.sessions ? `${s.heat.sessions} heat sessions` : "No heat sessions") : s.recovery.poor ? "Recovery is short" : "Nothing flagged";
    return `<button class="tp-row${B.sel === "sys:" + key ? " on" : ""}" data-act="bodyPick" data-k="sys:${key}"><span class="tp-tile bt">${dot(ORG_COL[organs[0]])}</span><span class="tp-t"><b>${esc(title)}</b><span>${esc(sub)}</span></span>${pill(...LEVEL[lv])}</button>`;
  }).join("") + `</div>`;
}
function bonesList(d) {
  return sect("Your skeleton") + `<div class="glass blist">` + Object.keys(BONE).map((k) => {
    const load = boneLoad(d.st, k), has = d.st.sessions && BONE_LOAD[k].length;
    return `<button class="tp-row${B.sel === k ? " on" : ""}" data-act="bodyPick" data-k="${k}"><span class="tp-tile bt">${dot(has && load >= 20 ? PLAIN.boneLoaded : PLAIN.bone)}</span><span class="tp-t"><b>${esc(BONE[k][0])}</b><span>${has ? `${Math.round(load)} sets through it this week` : esc(BONE[k][1].split(".")[0])}</span></span>${has ? pill(load >= 20 ? "Loaded" : load >= 6 ? "Some" : "Little", load >= 20 ? "ok" : "plain") : ""}</button>`;
  }).join("") + `</div><p class="small muted bnote">Gold bones took 20 or more sets this week from the muscles that pull on them.</p>`;
}
const showLen = (cm) => `${Math.round(fromCm(cm) * 10) / 10} ${lenUnit()}`;
function shapeCard() {
  const m = measures(), ref = B.atlas ? referenceTape(B.atlas.head) : null, on = fitOn();
  const h = m.heightCm ? (isKg() ? `${Math.round(m.heightCm)} cm` : `${Math.floor(m.heightCm / CM_PER_IN / 12)} ft ${Math.round((m.heightCm / CM_PER_IN) % 12)} in`) : "Not set";
  const from = B.atlas ? scalesFor(refHead(), m).from : {};
  const any = m.heightCm || m.weightKg || Object.keys(m.tape).length || m.scan;
  const fitted = on && B.atlas && !isReference(scalesFor(refHead(), m).scales);
  const lead = fitted ? "The model is the reference body reshaped to your numbers."
    : "The model is showing the reference body: an adult man, 172 cm." + (any && !on ? " Fitting is switched off." : m.weightKg && !m.heightCm ? " Add your height and it can use your weight." : "");
  let rows = `<div class="kv"><span>Height</span><b>${esc(h)}</b></div><div class="kv"><span>Weight</span><b>${m.weight ? `${m.weight.value} ${esc(m.weight.unit)} · ${esc(ago(m.weight.measured_on).toLowerCase())}` : "Not logged"}</b></div>`;
  for (const [k, label] of TAPE) {
    const src = from[k], tp = m.tape[k] != null ? `${showLen(m.tape[k])} · tape` : "";
    const v = src === "scan" ? (tp ? `${tp}, shape from photo` : m.heightCm ? `${showLen(m.scan.w[k] * m.heightCm)} across · photo` : "From your photo") : tp || (src === "weight" ? "From your weight" : src === "guess" ? "Follows the rest" : "—");
    rows += `<div class="kv"><span>${esc(label)}</span><b>${esc(v)}</b></div>`;
  }
  return sect("Your shape") + `<div class="glass pad"><p class="bwhy">${lead} It shows proportions. It cannot tell muscle from fat, and it is not a scan of your insides.</p>${rows}
    <div class="acts2"><button type="button" class="tp-btn" data-act="bodyMeasure">${icon("pencil")} Measurements</button><button type="button" class="tp-btn tp-ghost" data-act="bodyScan">${icon("body")} Scan from photos</button></div>
    ${any ? `<label class="bswitch"><input type="checkbox" data-chg="bodyFit"${on ? " checked" : ""}> Fit the model to me</label>` : ""}
    ${m.scan ? `<p class="small muted">Photo scan from ${esc(nice(m.scan.on))}. The photo itself was never stored or sent anywhere. <button type="button" class="blink" data-act="bodyScanClear">Remove the scan</button></p>` : ""}
    ${ref ? `<p class="small muted">Reference body: waist ${showLen(ref.waist)}, chest ${showLen(ref.chest)}, hips ${showLen(ref.hips)}.</p>` : ""}</div>`;
}

VIEWS.body = () => {
  const d = (B.data = read());
  if (B.sel && !(d.st.units[B.sel] || SUPPORT[B.sel] || BONE[B.sel] || ORGAN[B.sel] || B.sel.startsWith("sys:"))) B.sel = null;
  let h = backTop("Body", "Progress", "bodyBack", `<button class="ibtn" data-act="bodyHow" aria-label="How this works">${icon("bulb")}</button>`);
  h += stage();
  h += detail(d);
  h += legend(d);
  if (B.layer === "muscle") h += `<div class="glass pad bhead"><p>${headline(d)}</p></div>` + muscleList(d);
  else if (B.layer === "organ") h += systemsList(d);
  else if (B.layer === "bone") h += bonesList(d);
  else h += shapeCard();
  h += `<p class="small muted bcredit">Anatomy: BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. An adult male reference body, simplified and reshaped for this app. <button type="button" class="blink" data-act="bodyHow">How this works and its limits</button></p>`;
  return h;
};

ACT.goBody = () => go("body");
ACT.bodyBack = () => { B.sel = null; go("progress"); };
ACT.bodyRetry = () => { B.state = B.atlas ? "ready" : "idle"; render(); };   // with the model file already here there is nothing to load again
ACT.bodyLayer = (d) => { if (B.layer === d.v) return; B.layer = d.v; B.sel = null; B.filter = null; render(); if (B.view) B.view.reset(); };
ACT.bodyLens = (d) => { if (B.lens === d.v) return; B.lens = d.v; B.filter = null; render(); };
ACT.bodyFilter = (d) => { B.filter = B.filter === d.v ? null : d.v; render(); };
ACT.bodyClear = () => { B.sel = null; render(); if (B.view) B.view.reset(); };   // closing a card steps back to the whole body
ACT.bodyTurn = () => { if (!B.view) return; hideHint(); const front = Math.cos(B.view.cam.yaw) > 0; B.view.glide({ yaw: front ? Math.PI - 0.42 : -0.42 }); };
// Pin before the redraw and let go after it: the page is shorter while the model is off it, so the old place only exists then.
ACT.bodyBig = () => { B.big = !B.big; if (B.big) pinPage(true); render(); if (!B.big) pinPage(false); };
ACT.bodyPick = (d) => {
  hideHint();
  B.sel = B.sel === d.k ? null : d.k;
  render();
  if (!B.sel) return;
  // turn the model to it, and bring the model back into view
  if (B.view) {
    const ids = (selIds() || []).filter((g) => g >= 0), sys = B.sel.startsWith("sys:");
    if (ids.length) { const box = ids.map((g) => B.view.boxOf(g)).reduce((a, b) => [a[0].map((v, i) => Math.min(v, b[0][i])), a[1].map((v, i) => Math.max(v, b[1][i]))]); if (box[0][0] < 8) B.view.focus(box, sys || B.layer !== "muscle" ? undefined : BACK.has(B.sel) ? Math.PI - 0.35 : -0.35); }
  }
  const el = document.getElementById("bodystage"); if (el && el.getBoundingClientRect().top < 0) scrollTo({ top: 0, behavior: still() ? "auto" : "smooth" });
};
ACT.bodyHow = () => {
  const st = (k, text) => `<div class="bhow">${dot(COL[k])}<div><b>${STATUS[k].label}</b><span>${text}</span></div></div>`;
  sheet("How this works", `<p class="small muted">The colours come from your log, worked out on this phone. They are a reading of your training, not a measurement of the muscle.</p>
    ${st("growing", `${GROW_MIN} or more sets a week reach it, and its lifts are going up.`)}${st("steady", "Enough sets to keep it, and its lifts are level.")}${st("stalled", "Its main lifts have not beaten their best in three sessions.")}
    ${st("over", "A big jump in sets, or a very high week, while its lifts drop or your recovery is short.")}${st("low", `Fewer than ${GROW_MIN} sets a week reach it.`)}${st("fading", "Not trained for 18 days or more.")}
    <p class="small muted mt">A set counts 1 for the muscle a lift is built around and 0.5 for a muscle that helps. Recovery view: a muscle is rebuilding for about ${REBUILD_HOURS} hours after it was trained.</p>
    ${sect("What it cannot do")}<div class="deep"><p class="small">The body is one adult male reference model, reshaped to your measurements. It is not a scan of you. Photos and tape set proportions only: they cannot see muscle, fat, bone or organs. A DEXA scan does measure fat, lean tissue and bone, and even its numbers shift with hydration and from machine to machine. The organ readings compare your week with public health targets. None of this is medical advice.</p></div>
    ${sect("Where the numbers come from")}<div class="deep bsrc">${SOURCES.map((s) => `<p><b>${esc(s[1])}.</b> ${esc(s[2])} <a href="${esc(s[4])}" target="_blank" rel="noopener">${esc(s[3])}</a></p>`).join("")}</div>
    <p class="small muted">Anatomy: BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International.</p>
    <div class="acts"><button class="tp-btn" data-close>Close</button></div>`);
};

// ---------------------------------------------------------------- measurements
ACT.bodyMeasure = () => {
  const m = measures(), u = lenUnit(), hIn = m.heightCm ? m.heightCm / CM_PER_IN : null;
  const cur = (k) => (m.tape[k] != null ? Math.round(fromCm(m.tape[k]) * 10) / 10 : "");
  sheet("Measurements", `<p class="small muted">Private to you. A soft tape, relaxed, at the widest point of each (the waist at its narrowest). Leave blank what you do not know.</p>
    ${isKg() ? field("bmh", "Height (cm)", m.heightCm ? Math.round(m.heightCm) : "", "175", "text", "decimal") : `<div class="fgrid">${field("bmft", "Height (ft)", hIn ? Math.floor(hIn / 12) : "", "5", "text", "numeric")}${field("bmin", "and inches", hIn ? Math.round(hIn % 12) : "", "10", "text", "decimal")}</div>`}
    ${field("bmw", `Weight (${esc(unit())})`, "", m.weight ? `last ${m.weight.value}` : "", "text", "decimal")}
    <div class="fgrid">${TAPE.map(([k, label]) => field("bm_" + k, `${label} (${u})`, cur(k), "", "text", "decimal")).join("")}</div>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="bodyMeasureSave">Save</button></div>`);
};
ACT.bodyMeasureSave = () => {
  const u = lenUnit(), me = S.me;
  let cm = null;
  if (isKg()) cm = numVal("bmh"); else { const ft = numVal("bmft"), inch = numVal("bmin"); if (ft != null || inch != null) cm = ((ft || 0) * 12 + (inch || 0)) * CM_PER_IN; }
  if (cm != null && (cm < 90 || cm > 250)) return toast("Check the height");
  const w = numVal("bmw");
  if (w != null && (w < 30 || w > 700)) return toast("Check the weight");
  const put = (kind, value, un) => { const same = S.body.find((x) => x.kind === kind && x.measured_on === ymd()); const r = Object.assign(same || { kind, measured_on: ymd() }, { value, unit: un }); if (!same) S.body.push(r); touch(r); };
  // Check every field before saving any, so a bad one never leaves half the form saved.
  const m = measures(), tape = [];
  for (const [k, label] of TAPE) {
    const v = numVal("bm_" + k); if (v == null) continue;
    if (v < (u === "in" ? 4 : 10) || v > (u === "in" ? 100 : 250)) return toast(`Check ${label.toLowerCase()}`);
    tape.push([k, v]);
  }
  for (const [k, v] of tape) if (m.tape[k] == null || Math.abs(fromCm(m.tape[k]) - v) > 0.05) put(k, Math.round(v * 100) / 100, u);
  if (cm != null && Math.abs((me.height_cm || 0) - cm) > 0.05) { me.height_cm = Math.round(cm * 10) / 10; touchMe(); }
  if (w != null) put("weight", w, me.units);
  closeSheet(); B.layer = "shape"; render(); toast("Saved");
};
CHG.bodyFit = (v, d, el) => { S.me.settings.body_fit = !!el.checked; touchMe(); applyFit(); render(); };
ACT.bodyScan = () => {
  if (!B.atlas) return toast("The model has to load first");
  openScan({ head: () => B.atlas.head, done: () => { B.layer = "shape"; B.sel = null; render(); } });
};
ACT.bodyScanClear = () => { delete S.me.settings.bodyscan; touchMe(); render(); toast("Scan removed"); };
export { measures, applyFit };
// For the tests: the scales the model is currently drawn at.
if (typeof window !== "undefined") { window.__bodyScales = () => (B.atlas ? scalesFor(refHead(), fitOn() ? measures() : {}).scales : null); window.__body = B; window.__bodyFit = { scalesFor, fit, referenceTape }; }
