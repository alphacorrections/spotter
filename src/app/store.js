// Everything the app knows lives in one object, S, saved to this browser on
// every change. Rows use the database's column names, so syncing is a copy,
// not a translation. A row with _d set has changes the server has not seen.
import LIBRARY from "../data/exercises.json";
import TEMPLATES from "../data/templates.json";
import HOWTO from "../data/howto.json";
import { e1rm } from "../engine/progression.mjs";

const KEY = "spotter.v1";

function blank() {
  return {
    v: 1,
    me: {
      display_name: "", units: "lb", days_per_week: null, session_minutes: 60,
      equipment: [], no_go: [], increments: { upper: 5, lower: 10 },
      sex_for_estimate: null, birth_year: null, height_cm: null, activity_level: null,
      settings: { onboarded: false, focus: null },
    },
    exercises: [],   // lifts you made up
    shared: [],      // lifts Coach researched, the same list for everyone (see sharedRow)
    programs: [],    // plans you saved or shared
    blocks: [],      // your runs of a plan
    changes: [],     // why a slot changed
    activities: [],  // every session, any domain, with its efforts inside
    body: [], health: [], nutrition: [],
    saved: [],       // workouts seen elsewhere, saved to try
    dels: [],        // rows deleted here that the server still has
    sync: { at: 0, error: null },
  };
}

// Is the phone keeping what you log? full: the last save was refused. damaged: the saved file could not be read.
export const DISK = { full: false, damaged: false, listeners: [] };
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return blank(); /* storage blocked: run from memory */ }
  if (!raw) return blank();
  try { return Object.assign(blank(), JSON.parse(raw)); }
  catch (e) {   // unreadable: set it aside before anything is saved over it
    DISK.damaged = true;
    try { localStorage.setItem(KEY + ".damaged", raw); localStorage.removeItem(KEY); } catch (e2) { /* no room for a copy */ }
    return blank();
  }
}
function write() {
  const was = DISK.full;
  const put = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } };
  let ok = put();
  if (!ok) { try { localStorage.removeItem(KEY + ".damaged"); } catch (e) { /* blocked */ } ok = put(); }   // the set-aside copy goes before today's sets do
  DISK.full = !ok;   // keep running from memory, and say so
  if (DISK.full !== was) DISK.listeners.forEach((fn) => fn());
}

export const S = load();
let saveTimer = null;
const listeners = [];
export function onSave(fn) { listeners.push(fn); }
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    write();
    listeners.forEach((fn) => fn());
  }, 60);
}
export function saveNow() {
  clearTimeout(saveTimer);
  write();
}
export function replaceState(next) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, blank(), next);
  saveNow();
}
// _d counts edits, so an upload in flight can tell whether the row changed again while it was sending.
export function touch(row) { row._d = (row._d || 0) + 1; save(); return row; }
export function touchMe() { S.me._d = (S.me._d || 0) + 1; save(); }

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

// ---------------------------------------------------------------- dates
export function ymd(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function daysBetween(a, b) {
  const A = new Date(a.length === 10 ? a + "T12:00:00" : a), B = new Date(b.length === 10 ? b + "T12:00:00" : b);
  return Math.round((new Date(ymd(B) + "T12:00:00") - new Date(ymd(A) + "T12:00:00")) / 86400000);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function nice(iso) {
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return `${MON[d.getMonth()]} ${d.getDate()}`;
}
export function ago(iso) {
  const n = daysBetween(iso, ymd());
  return n <= 0 ? "Today" : n === 1 ? "Yesterday" : n < 7 ? `${n} days ago` : nice(iso);
}

// ---------------------------------------------------------------- library
// A few library lifts came with no photos or steps. Their write-ups live in howto.json.
for (const x of LIBRARY) { const h = HOWTO[x.id]; if (h) Object.assign(x, h); }
const LIB = new Map(LIBRARY.map((x) => [x.id, x]));
export const library = LIBRARY;
export const templates = TEMPLATES;
/** A lift Coach researched, as the database has it, in the shape the library uses. */
export const sharedRow = (r) => ({ id: r.id, name: r.name, domain: r.domain || "strength", equipment: r.equipment || "other", mechanic: r.mechanic || null, muscles: r.primary_muscles || [], secondary: r.secondary_muscles || [], region: r.region || "upper",
  load_type: r.load_type || "external", measure: r.measure || "reps", unilateral: !!r.unilateral, tags: r.tags || [], img: 0, steps: r.instructions || [], tips: r.tips || [], aliases: r.aliases || [], sources: r.sources || [], added_by: r.added_by || null, retired: !!r.retired, src: "coach" });
const own = (x) => ({ ...x, muscles: x.primary_muscles || x.muscles || [], secondary: x.secondary_muscles || x.secondary || [], steps: x.instructions || [] });
export function ex(id) {
  const lib = LIB.get(id) || S.shared.find((x) => x.id === id); if (lib) return lib;
  const mine = S.exercises.find((x) => x.id === id);
  return mine ? own(mine) :
    { id, name: String(id || "Exercise").replace(/^[uc]_/, "").replace(/_/g, " "), muscles: [], secondary: [], equipment: "other", region: "upper", load_type: "external", measure: "reps", domain: "strength" };
}
/** Every lift you can pick: your own, the ones Coach added for everyone, and the library. */
export function allExercises() { return S.exercises.map(own).concat(S.shared.filter((x) => !x.retired), LIBRARY); }
export function template(slug) { return TEMPLATES.find((t) => t.slug === slug) || S.programs.find((p) => p.slug === slug)?.template || null; }
export function imageUrl(id, n = 0) {
  const e = LIB.get(id);
  return e && e.img ? `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${encodeURIComponent(id)}/${n}.jpg` : null;
}
export function howToUrl(id) {
  return LIB.get(id)?.img ? `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${encodeURIComponent(id)}.json` : null;
}

/** The equipment to plan around: null means "everything", an empty list means "none". */
export function gear() { return S.me.settings.gear === "none" ? [] : S.me.equipment.length ? S.me.equipment : null; }

// ---------------------------------------------------------------- units
export const isKg = () => S.me.units === "kg";
export const unit = () => S.me.units;
export const loadStep = () => (isKg() ? 2.5 : 5);
/** Template increments are written in pounds. In kilos, halve them: 5 lb -> 2.5 kg. */
export const incFor = (inc) => (inc == null ? null : isKg() ? inc / 2 : inc);
export function fmtW(w) { return !w ? "BW" : String(Math.round(w * 100) / 100); }   // no added weight reads as body weight
export function fmtN(n) { return n == null ? "" : String(Math.round(n * 10) / 10); }

// ---------------------------------------------------------------- blocks
export function activeBlock() { return S.blocks.find((b) => b.status === "active") || null; }
export function openSession() { return S.activities.find((a) => a.open) || null; }
export function finished(domain) {
  return S.activities.filter((a) => !a.open && (!domain || a.domain === domain)).sort((a, b) => a.started_at.localeCompare(b.started_at));
}

// ---------------------------------------------------------------- history
/** Every finished session that included this lift, oldest first, with its work sets and best e1RM. */
/** Easy weeks, from every plan: [{ from, to }] as yyyy-mm-dd. Sets lifted in one never set future targets. */
export function easyWeeks() { return S.blocks.flatMap((b) => (b.plan && b.plan.deloads) || []); }
export function inEasyWeek(when) { const d = typeof when === "string" && when.length === 10 ? when : ymd(new Date(when)); return easyWeeks().some((w) => d >= w.from && d <= w.to); }
/** The week after an easy week ends: the first sessions back, where matching your old numbers is the goal. */
export function inComeback(when) {
  const d = typeof when === "string" && when.length === 10 ? when : ymd(new Date(when));
  return easyWeeks().some((w) => { if (!w.ended) return false; const end = new Date(w.to + "T12:00"); end.setDate(end.getDate() + 7); return d > w.to && d <= ymd(end); });
}
export function historyFor(exerciseId) {
  const out = [];
  for (const a of finished("strength")) {
    if (inEasyWeek(a.started_at)) continue;
    const sets = (a.efforts || []).filter((e) => e.exercise_id === exerciseId && e.kind === "work" && e.reps != null)
      .sort((x, y) => x.seq - y.seq).map((e) => ({ weight: e.weight, reps: e.reps }));
    if (!sets.length) continue;
    const best = Math.max(...sets.map((s) => (s.weight ? e1rm(s.weight, s.reps) : s.reps)));
    out.push({ id: a.id, at: a.started_at, title: a.title, sets, best });
  }
  return out;
}
export function lastSets(exerciseId) {
  const h = historyFor(exerciseId);
  return h.length ? h[h.length - 1].sets : [];
}
export function lastStrengthDay() {
  const f = finished("strength");
  return f.length ? f[f.length - 1].started_at : null;
}

// ---------------------------------------------------------------- deleting
export function removeActivity(id) {
  const i = S.activities.findIndex((a) => a.id === id);
  if (i < 0) return;
  const [a] = S.activities.splice(i, 1);
  if (a.pushed) S.dels.push({ t: "activities", id });
  save();
}

export function exportData() { return JSON.stringify(S, null, 1); }
