// Where the plan, the history and the coaching rules meet. Screens call these;
// nothing here touches the page.
import { S, touch, save, uid, ymd, daysBetween, ex, activeBlock, openSession, finished, historyFor, lastSets, lastStrengthDay, loadStep, incFor, unit, gear, inEasyWeek , touchMe , inComeback } from "./store.js";
import { slotSpec, planSets, blockPosition, verdict, e1rm, phaseForWeek } from "../engine/progression.mjs";
import { deloadCheck, gapRule, stepTarget } from "../engine/coach.mjs";
import { trendOf } from "../engine/trends.mjs";

// ---------------------------------------------------------------- blocks
// Plan sizes. Every slot carries a tier (1 Starter, 2 Standard, 3 Full); a plan run at size N keeps tiers up to N.
export const SIZES = [[1, "Starter", "The essentials. Shortest sessions."], [2, "Standard", "The full plan most people should run."], [3, "Full", "Extra work for lagging areas. Longest sessions."]];
export const sizeName = (n) => (SIZES.find((s) => s[0] === n) || [])[1] || "";
export const hasSizes = (plan) => plan.sessions.some((s) => s.slots.some((x) => (x.tier || 1) > 1));
export function sizePlan(plan, n) {
  const p = JSON.parse(JSON.stringify(plan));
  if (!hasSizes(p)) return p;
  p.sessions.forEach((s) => { s.slots = s.slots.filter((x) => (x.tier || 1) <= n); });
  p.size = n;
  return p;
}
/** Lifts per day and rough minutes per session at a size. */
export function sizeFacts(plan, n) {
  const p = sizePlan(plan, n), per = p.sessions.map((s) => s.slots.length);
  const secs = p.sessions.map((s) => s.slots.reduce((t, x) => { const r = p.roles?.[x.role] || {}; return t + (x.sets ?? r.sets ?? 3) * ((x.rest_s ?? r.rest_s ?? 90) + 45); }, 0));
  const lo = Math.min(...per), hi = Math.max(...per), avg = secs.reduce((a, c) => a + c, 0) / secs.length / 60;
  return { lifts: lo === hi ? String(lo) : `${lo} to ${hi}`, minutes: Math.round(avg / 5) * 5 };
}
/**
 * Change the size of a running block. Lifts you swapped keep your swap, lifts you added yourself stay,
 * history is untouched. Lifts you removed by hand come back if the new size includes them.
 */
export function resizeBlock(b, tpl, n) {
  const want = sizePlan(tpl, n);
  for (const s of b.plan.sessions) {
    const ws = want.sessions.find((x) => x.key === s.key); if (!ws) continue;
    const mine = new Map(s.slots.map((x) => [x.key, x])), all = new Set(tpl.sessions.find((x) => x.key === s.key).slots.map((x) => x.key));
    s.slots = ws.slots.map((x) => (mine.has(x.key) ? Object.assign(mine.get(x.key), { tier: x.tier }) : x)).concat(s.slots.filter((x) => !all.has(x.key)));
  }
  for (const [k, v] of Object.entries(want.roles || {})) if (!b.plan.roles[k]) b.plan.roles[k] = v;
  b.plan.size = n; touch(b);
  return b;
}
/** Has this block drifted from the plan at its size (a lift removed, added or swapped)? */
export function isCustom(b, tpl) {
  if (!tpl || !b.plan.size || !hasSizes(tpl)) return false;
  const want = sizePlan(tpl, b.plan.size);
  return want.sessions.some((ws) => { const s = b.plan.sessions.find((x) => x.key === ws.key); return !s || s.slots.length !== ws.slots.length || ws.slots.some((x, i) => { const m = s.slots.find((y) => y.key === x.key); return !m || m.exercise !== x.exercise; }); });
}
/** A block started before sizes existed: work out which size it is closest to and remember it. */
export function ensureSize(b, tpl) {
  if (!b || b.plan.size || !tpl || !hasSizes(tpl)) return b;
  const have = new Set(b.plan.sessions.flatMap((s) => s.slots.map((x) => x.key)));
  let best = 2, score = -1;
  for (const n of [1, 2, 3]) {
    const keys = new Set(sizePlan(tpl, n).sessions.flatMap((s) => s.slots.map((x) => x.key)));
    const both = [...keys].filter((k) => have.has(k)).length, sc = both / (keys.size + have.size - both || 1);
    if (sc > score) { score = sc; best = n; }
  }
  b.plan.size = best; touch(b);
  return b;
}
export function startBlock(tpl, opts = {}) {
  S.blocks.filter((b) => b.status === "active").forEach((b) => { b.status = "paused"; touch(b); });
  const b = {
    id: uid(), title: tpl.title, focus: tpl.focus, nutrition_phase: opts.nutritionPhase || null,
    program_slug: tpl.slug, program_id: opts.programId || null, group_block_id: opts.groupBlockId || null,
    plan: hasSizes(tpl) ? sizePlan(tpl, opts.size || tpl.size || 2) : JSON.parse(JSON.stringify(tpl)), status: "active", position: opts.position || 0,
    started_on: ymd(), finished_on: null, last_done: null,
  };
  if (opts.style === "straight" && hasStyles(b.plan)) b.plan.style = "straight";
  S.blocks.push(b);
  touch(b);
  return b;
}
export function endBlock(b, status) { b.status = status || "done"; b.finished_on = ymd(); touch(b); }
export function resumeBlock(b) {
  S.blocks.filter((x) => x.status === "active").forEach((x) => { x.status = "paused"; touch(x); });
  b.status = "active"; b.finished_on = null; touch(b);
}
export function pos(b) { return blockPosition(b.plan, b.position); }
/**
 * Put the days of the week in a new order. order = the old rotation indexes, in the order you want.
 * The week you are in carries on: sessions already done this week stay done, and the next one up is the
 * first day in the new order you have not done yet. If the week is finished, next week starts at the top.
 */
export function reorderDays(b, order) {
  const old = b.plan.rotation, len = old.length;
  if (!Array.isArray(order) || order.length !== len || new Set(order).size !== len || order.some((i) => !old[i])) return false;
  const week = Math.floor(b.position / len) + 1;
  b.plan.rotation = order.map((i) => old[i]);
  const done = (key) => S.activities.some((a) => a.block_id === b.id && a.week === week && a.session_key === key && a.ended_at);
  const next = b.plan.rotation.findIndex((e) => e.session && !done(e.session));
  b.position = (week - 1) * len + (next < 0 ? len : next);
  touch(b);
  return true;
}
/** Say where you are in the plan: which week, and which day of it is up next. History is untouched. */
export function setPlace(b, week, index) {
  const len = b.plan.rotation.length;
  if (!Number.isInteger(week) || !Number.isInteger(index) || !(week >= 1 && week <= b.plan.weeks) || !(index >= 0 && index < len)) return false;
  b.position = (week - 1) * len + index; b.plan.placed_at = new Date().toISOString(); touch(b);
  return true;
}
// ---- Easy week (a deload). Same lifts, a third fewer sets, last time's weights, nothing pushed.
// Sessions in it don't set future targets. When it ends, the plan picks up where you chose.
export function easyWeek(b, day = ymd()) { return ((b && b.plan.deloads) || []).find((w) => !w.ended && day >= w.from && day <= w.to) || null; }
export function startEasyWeek(b, to, resume) {
  const from = ymd(), len = b.plan.rotation.length;
  if (!(to >= from) || daysBetween(from, to) > 13) return false;
  if (resume && resume.week != null && !Number.isInteger(+resume.week)) return false;
  const week = Math.min(Math.max(1, resume && resume.week ? +resume.week : Math.floor(b.position / len) + 1), b.plan.weeks);
  const first = b.plan.rotation.findIndex((e) => e.session);
  b.plan.deloads = (b.plan.deloads || []).filter((w) => w.ended || w.to < from).concat([{ from, to, resume: { week, index: first } }]);
  touch(b);
  return true;
}
/** End the easy week now (or when its last day has passed) and put the plan back where it was chosen to resume. */
export function endEasyWeek(b, early) {
  const w = ((b && b.plan.deloads) || []).find((x) => !x.ended);
  if (!w) return false;
  const yest = ymd(new Date(Date.now() - 864e5));
  if (early && yest < w.from) b.plan.deloads = b.plan.deloads.filter((x) => x !== w);
  else if (early) w.to = yest;
  w.ended = ymd();
  setPlace(b, w.resume.week, w.resume.index);
  b.last_done = null; touch(b);
  return true;
}
export function sessionOf(b, key) { return b.plan.sessions.find((s) => s.key === key); }

/** How many rest entries sit at the block's current position. */
function restRun(b) {
  let n = 0;
  const len = b.plan.rotation.length;
  while (n < len && b.plan.rotation[(b.position + n) % len].rest) n++;
  return n;
}

/**
 * What Today should show. Missed days shift the block forward: a rest day only
 * holds you back on the day it falls on.
 */
export function todayState() {
  const open = openSession();
  if (open) return { kind: "open", activity: open, block: activeBlock() };
  const b = activeBlock();
  if (!b) return { kind: "none" };
  // An easy week whose last day has passed hands the plan back.
  const ew = (b.plan.deloads || []).find((w) => !w.ended);
  if (ew && ymd() > ew.to) endEasyWeek(b);
  // A session done out of order this week is not asked for again when its turn comes. Easy-week sessions don't count once it is over.
  // Nor do sessions logged before you last set your place by hand (going back to week 1 starts it clean).
  const counts = (a) => (!inEasyWeek(a.started_at) || !!easyWeek(b)) && !(b.plan.placed_at && a.started_at < b.plan.placed_at);
  for (let p0 = pos(b), n = 0; !p0.done && p0.entry.session && n < b.plan.rotation.length && S.activities.some((a) => a.block_id === b.id && a.week === p0.week && a.session_key === p0.entry.session && a.ended_at && counts(a)); p0 = pos(b), n++) { b.position += 1; touch(b); }
  let p = pos(b);
  if (p.done) return { kind: "complete", block: b };
  if (b.last_done) {
    // The day you last trained is the day your last plan session ended (it may have been fixed after the fact).
    const ends = S.activities.filter((a) => a.block_id === b.id && a.ended_at && a.domain === "strength").map((a) => ymd(new Date(a.ended_at))).sort();
    const real = ends[ends.length - 1];
    if (real && real < b.last_done) { b.last_done = real; touch(b); }
  }
  const since = b.last_done ? daysBetween(b.last_done, ymd()) : null;
  if (since === 0) {
    const next = nextSession(b);
    return { kind: "done_today", block: b, pos: p, next };
  }
  if (p.entry.rest) {
    const run = restRun(b);
    if (since != null && since <= run) return { kind: "rest", block: b, pos: p, entry: b.plan.rotation[(b.position + since - 1) % b.plan.rotation.length], next: nextSession(b) };
    b.position += run; touch(b);       // rest days already passed on the calendar
    p = pos(b);
    if (p.done) return { kind: "complete", block: b };
  }
  return { kind: "session", block: b, pos: p, session: sessionOf(b, p.entry.session) };
}
export function nextSession(b) {
  const len = b.plan.rotation.length;
  for (let i = 0; i < len; i++) {
    const position = b.position + i, p = blockPosition(b.plan, position);
    if (p.done) return null;
    if (p.entry.session) return { session: sessionOf(b, p.entry.session), week: p.week, position };
  }
  return null;
}
export function skipRest(b) { b.position += restRun(b); touch(b); }

// ---------------------------------------------------------------- planning a session
export function gap() {
  const last = lastStrengthDay();
  return gapRule(last ? daysBetween(last, ymd()) : null);
}

/** The spec for a slot this week, with any swap applied and the increment in the user's units. */
export function specFor(plan, slotKey, week, exerciseId) {
  const spec = slotSpec(plan, slotKey, Math.min(week, plan.weeks));
  if (exerciseId && exerciseId !== spec.exercise) { spec.exercise = exerciseId; spec.name = null; }
  const e = ex(spec.exercise);
  if (e.load_type === "bodyweight" && spec.load === "external" && !spec.increment) spec.load = "bodyweight";
  if (e.measure === "seconds") spec.measure = "seconds";
  // The plan says body weight, but you load this lift (a machine or a plate last time): give the weight box back.
  if (spec.load === "bodyweight" && e.load_type !== "bodyweight" && lastSets(spec.exercise).some((s) => s.weight > 0)) spec.load = "external";
  spec.increment = spec.load === "bodyweight" ? null : incFor(spec.increment) ?? incFor(e.region === "lower" ? S.me.increments.lower : S.me.increments.upper);
  return spec;
}
export function targetsFor(spec) {
  return planSets(spec, lastSets(spec.exercise), { loadFactor: gap().loadFactor, step: loadStep() });
}
/** A plain spec for a lift added on the fly, outside any plan. */
export function adhocSpec(exerciseId) {
  const e = ex(exerciseId);
  const bw = e.load_type === "bodyweight";
  return {
    slotKey: null, exercise: exerciseId, name: null, role: "accessory", active: true, sets: 3,
    reps: e.measure === "seconds" ? [30, 60] : [8, 12], measure: e.measure || "reps", load: bw ? "bodyweight" : "external",
    increment: bw ? null : incFor(e.region === "lower" ? S.me.increments.lower : S.me.increments.upper),
    effort: { text: "Stop 1 to 2 reps short of failure" }, restS: 90, superset: null, intensifier: null,
    progression: { type: "double_progression" },
  };
}

export function startSession(b, sessionKey) {
  const p = pos(b), session = sessionOf(b, sessionKey);
  const a = {
    id: uid(), domain: "strength", title: session.title, block_id: b.id, week: Math.min(p.week, b.plan.weeks), session_key: sessionKey,
    started_at: new Date().toISOString(), ended_at: null, open: 1, efforts: [], swaps: {}, draft: {},
    items: session.slots.filter((s) => slotSpec(b.plan, s.key, Math.min(p.week, b.plan.weeks)).active).map((s) => ({ slot_key: s.key, exercise_id: s.exercise })),
  };
  a.plan_sig = a.items.map((it) => [it.slot_key, it.exercise_id]);
  S.activities.push(a); save();
  return a;
}
/**
 * Edit the plan while that day's session is open, and the session follows: swapped lifts change, new ones appear,
 * removed ones go, the order matches. Anything you have already logged today stays exactly as you logged it,
 * and so do lifts you added or dropped for today only.
 */
export function syncOpenSession() {
  const a = S.activities.find((x) => x.open && x.domain === "strength" && x.block_id && x.session_key); if (!a) return false;
  const b = S.blocks.find((x) => x.id === a.block_id), session = b && b.plan.sessions.find((s) => s.key === a.session_key); if (!session) return false;
  const now = session.slots.filter((s) => slotSpec(b.plan, s.key, a.week || 1).active).map((s) => [s.key, s.exercise]);
  // Sessions started before this existed have no record of the plan they began with: take what's on screen as that record.
  const was = a.plan_sig || a.items.filter((it) => it.slot_key).map((it) => [it.slot_key, it.exercise_id]);
  if (JSON.stringify(was) === JSON.stringify(now)) { if (!a.plan_sig) a.plan_sig = now; return false; }
  const old = new Map(was), logged = (k) => a.efforts.some((e) => e.slot_key === k), have = new Map(a.items.filter((it) => it.slot_key).map((it) => [it.slot_key, it]));
  const next = [];
  for (const [k, exId] of now) {
    const it = have.get(k);
    if (it && (logged(k) || old.get(k) === exId)) next.push(it);                 // untouched in the plan, or already under way: leave it
    else if (it || !old.has(k) || old.get(k) !== exId) next.push({ slot_key: k, exercise_id: exId });   // swapped or new in the plan
    // else: still in the plan, unchanged, and you dropped it for today. It stays dropped.
  }
  for (const it of a.items) {
    if (!it.slot_key) next.push(it);                                             // lifts you added for today
    else if (!now.some(([k]) => k === it.slot_key) && logged(it.slot_key)) next.push(it);   // removed from the plan, but you did sets
  }
  for (const k of Object.keys(a.draft || {})) if (!next.some((it) => itemKey(it) === k)) delete a.draft[k];
  a.items = next; a.plan_sig = now; save();
  return true;
}
export function startFreeSession() {
  const a = { id: uid(), domain: "strength", title: "Workout", block_id: null, week: null, session_key: null,
    started_at: new Date().toISOString(), ended_at: null, open: 1, efforts: [], swaps: {}, draft: {}, items: [] };
  S.activities.push(a); save();
  return a;
}
/** Spec and targets for one card of the open session. */
export function itemPlan(a, item) {
  const b = a.block_id ? S.blocks.find((x) => x.id === a.block_id) : null;
  const spec = item.slot_key && b ? specFor(b.plan, item.slot_key, a.week, item.exercise_id) : adhocSpec(item.exercise_id);
  if (item.sets) spec.sets = item.sets;
  if (b && easyWeek(b, ymd(new Date(a.started_at)))) {
    spec.sets = Math.max(1, Math.round(spec.sets * 2 / 3)); spec.intensifier = null; spec.progression = { type: "hold" };
    spec.effort = { text: "Easy week: last time's weights, stop 3 or more reps short of failure" }; spec.easy = true;
  } else if (firstBack(spec.exercise, a)) {
    // First time on this lift since the easy week: aim to match, not beat. A dip here is expected.
    spec.progression = { type: "hold" }; spec.back = true;
    spec.effort = { ...(spec.effort || {}), text: "First week back: match last time. Level or a little down is normal today." };
  }
  return { spec, targets: targetsFor(spec), block: b };
}
/** Is this the first session on a lift since an easy week ended (within the week after it)? */
export function firstBack(exerciseId, a) {
  const at = a ? a.started_at : new Date().toISOString();
  if (!inComeback(at)) return false;
  return !finished("strength").some((x) => x.id !== (a && a.id) && inComeback(x.started_at) && x.started_at < at && (x.efforts || []).some((e) => e.exercise_id === exerciseId && e.kind === "work"));
}
export const comeback = () => inComeback(ymd());
export const itemKey = (item) => item.slot_key || "x:" + item.exercise_id;
export function setsLogged(a, item) {
  return a.efforts.filter((e) => (item.slot_key ? e.slot_key === item.slot_key : !e.slot_key && e.exercise_id === item.exercise_id) && e.kind === "work").sort((x, y) => x.set_number - y.set_number);
}

export function logSet(a, item, n, weight, reps) {
  const { spec, targets, block } = itemPlan(a, item);
  const t = targets[Math.min(n - 1, targets.length - 1)] || {};
  const prev = lastSets(spec.exercise);
  const before = prev.length ? prev[Math.min(n - 1, prev.length - 1)] : null;
  const range = Array.isArray(spec.reps) ? spec.reps : [1, 999];
  const v = verdict({ weight: weight ?? 0, reps }, before ? { weight: before.weight ?? 0, reps: before.reps } : null, range,
    { nutritionPhase: block?.nutrition_phase, progression: spec.progression?.type });
  const e = {
    id: uid(), seq: 0, exercise_id: spec.exercise, slot_key: item.slot_key || null, set_number: n, kind: "work",
    weight: spec.load === "bodyweight" ? null : weight, weight_unit: spec.load === "bodyweight" ? null : unit(), reps,
    target_weight: t.weight ?? null, target_reps_low: t.low ?? null, target_reps_high: t.high ?? null,
    verdict: spec.easy && before ? "held" : spec.back && v.code === "down" ? "back" : v.code, logged_at: new Date().toISOString(),
  };
  a.efforts.push(e);
  a.efforts.forEach((x, i) => { x.seq = i; });
  save();
  return { effort: e, verdict: spec.easy && before ? { code: "held", text: "Held", tone: "ok" } : spec.back && v.code === "down" ? { code: "back", text: "First week back", tone: "plain" } : v };
}
export function addExtra(a, parent, kind, weight, reps) {
  const e = { id: uid(), seq: a.efforts.length, exercise_id: parent.exercise_id, slot_key: parent.slot_key, set_number: parent.set_number, kind,
    parent_id: parent.id, weight, weight_unit: parent.weight_unit, reps, logged_at: new Date().toISOString() };
  a.efforts.push(e); save();
  return e;
}
/** Sets of this lift you chose to skip in this session. */
export function setsSkipped(a, item) {
  return a.efforts.filter((e) => (item.slot_key ? e.slot_key === item.slot_key : !e.slot_key && e.exercise_id === item.exercise_id) && e.kind === "skip");
}
/** Mark a set as skipped, with a reason. It is kept with the session, and never counts as a lifted set. */
export function skipSet(a, item, n, reason, note) {
  const { spec } = itemPlan(a, item);
  a.efforts.push({ id: uid(), seq: a.efforts.length, exercise_id: spec.exercise, slot_key: item.slot_key || null, set_number: n, kind: "skip", weight: null, reps: null,
    note: [reason, note].filter(Boolean).join(": ").slice(0, 200) || null, extra: { reason: reason || null }, logged_at: new Date().toISOString() });
  a.efforts.forEach((x, i) => { x.seq = i; });
  save();
}
export function unlog(a, effortId) {
  a.efforts = a.efforts.filter((e) => e.id !== effortId && e.parent_id !== effortId);
  a.efforts.forEach((x, i) => { x.seq = i; });
  save();
}

/** When a session really ended: now, unless the last set was hours ago (you forgot to tap Finish). Then shortly after that set. */
export function sessionEnd(a, now = Date.now()) {
  const last = Math.max(0, ...(a.efforts || []).map((e) => Date.parse(e.logged_at) || 0));
  return last && now - last > 2 * 3600e3 ? new Date(last + 5 * 60e3) : new Date(now);
}
export function finishSession(a, rating, note) {
  const end = sessionEnd(a);
  a.ended_at = end.toISOString();
  a.duration_s = Math.max(0, Math.round((new Date(a.ended_at) - new Date(a.started_at)) / 1000));
  if (rating) a.checkin = { rating, note: null };
  a.note = note || null;
  delete a.open; delete a.draft; delete a.items; delete a.swaps; delete a.warm; delete a.fold; delete a.plan_sig;
  touch(a);
  const b = a.block_id ? S.blocks.find((x) => x.id === a.block_id) : null;
  if (b && b.status === "active") {
    const p = pos(b);
    if (p.entry.session === a.session_key) b.position += 1;
    b.last_done = ymd(end);
    if (pos(b).done) { b.status = "done"; b.finished_on = ymd(end); }
    touch(b);
  }
}
export function discardSession(a) { S.activities.splice(S.activities.indexOf(a), 1); save(); }

// ---------------------------------------------------------------- swapping
export function swapNow(a, item, toId, scope, reason) {
  const from = item.exercise_id;
  item.exercise_id = toId;
  const b = a.block_id ? S.blocks.find((x) => x.id === a.block_id) : null;
  if (b && item.slot_key) {
    if (scope === "block") {
      for (const s of b.plan.sessions) for (const sl of s.slots) if (sl.key === item.slot_key) { sl.exercise = toId; delete sl.display_name; delete sl.alternates; }
      touch(b);
    }
    S.changes.push({ id: uid(), block_id: b.id, slot_key: item.slot_key, from_exercise: from, to_exercise: toId, scope, reason, changed_at: new Date().toISOString(), _d: 1 });
  }
  // Pain means this lift should not come back by itself, in this block or the next.
  if (reason === "pain" && !S.me.no_go.some((n) => n.exercise_id === from)) {
    S.me.no_go.push({ exercise_id: from, reason: "pain", since: ymd() });
    S.me._d = (S.me._d || 0) + 1;
  }
  save();
}
export function isNoGo(id) { return S.me.no_go.some((n) => n.exercise_id === id); }

/** Stand-ins for a lift: same main muscle, doable with the user's equipment, nothing on the no-go list. */
export function alternatives(exerciseId, pool, filter) {
  const base = ex(exerciseId);
  const muscle = base.muscles?.[0];
  const have = gear();
  const fits = (e) => e.equipment === "none" || e.equipment === "other" || !have || have.includes(e.equipment);
  return pool.filter((e) => e.id !== exerciseId && e.domain === "strength" && e.muscles?.[0] === muscle && !isNoGo(e.id) && (filter !== "gym" || fits(e)) && (filter !== "bodyweight" || e.load_type === "bodyweight"))
    .map((e) => ({ e, score: (e.mechanic === base.mechanic ? 2 : 0) + (e.equipment === base.equipment ? 1 : 0) + (fits(e) ? 2 : 0) + (e.tags?.includes("low_back_friendly") ? 0.5 : 0) }))
    .sort((x, y) => y.score - x.score || x.e.name.localeCompare(y.e.name)).map((x) => x.e);
}

// ---------------------------------------------------------------- coaching signals
/** Lifts in the active block whose best estimated 1RM has not moved in three sessions. */
export function stalls() {
  const b = activeBlock();
  if (!b) return [];
  const ids = [...new Set(b.plan.sessions.flatMap((s) => s.slots.filter((sl) => sl.role !== "finisher").map((sl) => sl.exercise)))];
  return ids.filter((id) => ex(id).load_type !== "bodyweight" && ["stalled", "down"].includes(trendOf(historyFor(id).filter((h) => !inComeback(h.at))))).map((id) => ex(id));
}
/** opts.noWearable: judge sleep only from what you typed in, never from a linked device (for anything sent to Ask Coach). */
export function deload(opts = {}) {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const ratings = finished().filter((a) => a.started_at >= weekAgo && a.checkin).map((a) => a.checkin.rating);
  const day = (n) => ymd(new Date(Date.now() - n * 86400000));
  const sleep = (from, to) => { const xs = S.health.filter((h) => h.sleep_minutes && (!opts.noWearable || !h.source || h.source === "manual") && h.day <= day(from) && h.day > day(to)).map((h) => h.sleep_minutes); return xs.length >= 3 ? xs.reduce((a, c) => a + c, 0) / xs.length : null; };
  return deloadCheck({ stalledCount: stalls().length, ratings, sleepRecent: sleep(0, 7), sleepBaseline: sleep(7, 35) });
}

// ---------------------------------------------------------------- walking
export function stepsByDay() {
  const m = new Map();
  for (const h of S.health) if (h.steps) m.set(h.day, Math.max(m.get(h.day) || 0, h.steps));
  for (const a of finished("walking")) for (const e of a.efforts || []) if (e.steps) { const d = ymd(new Date(a.started_at)); m.set(d, Math.max(m.get(d) || 0, e.steps)); }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}
export function stepGoal() {
  const days = stepsByDay().filter(([d]) => d < ymd()).slice(-14).map(([, n]) => n);
  return stepTarget(days);
}

export { e1rm, phaseForWeek };

// ---- Rest between sets. The plan sets a base per lift; the person picks Short, Standard or Long,
// and can nudge a single lift with the timer's -30 / +30.
export const REST_MODES = [["short", "Short"], ["standard", "Standard"], ["long", "Long"]];
const r15 = (s) => Math.round(s / 15) * 15;
export function restScale(base, mode) {
  if (!base) return base;
  if (mode === "short") return Math.max(Math.min(base, 60), r15(base * 0.7));
  if (mode === "long") return r15(base >= 120 ? base * 1.2 : base * 1.6);
  return base;
}
export function restFor(spec) {
  const st = S.me.settings, own = st.restLift && st.restLift[spec.exercise];
  return own || restScale(spec.restS, st.rest || "standard");
}
export function setLiftRest(exercise, secs) {
  const st = S.me.settings; st.restLift ||= {};
  st.restLift[exercise] = Math.min(600, Math.max(30, secs)); touchMe();
  return st.restLift[exercise];
}
/** Count sets where the timer was cut short and the reps still came. Enough of them earns the Short suggestion. */
export function noteRest(gap, planned, hit) {
  if (!planned || gap == null || gap < 20 || gap > planned * 3) return;   // quick taps are corrections, long gaps are breaks
  const st = S.me.settings, t = (st.restSeen ||= { short: 0, n: 0 });
  t.n++; if (gap < planned * 0.75 && hit) t.short++;
  if (t.n > 40) { t.n = Math.round(t.n / 2); t.short = Math.round(t.short / 2); }
  touchMe();
}
export function suggestShortRest() {
  const st = S.me.settings, t = st.restSeen;
  return (st.rest || "standard") !== "short" && !st.restHintNo && t && t.n >= 15 && t.short / t.n >= 0.7;
}

// ---- How the weeks run. Hypertrophy plans with two phases can run phased (build, then heavy) or straight.
export const STYLES = [["phased", "Build, then heavy", "Weeks 1 to 4 build reps with finishers. Weeks 5 to 8 go heavier with lower reps and last-set techniques."],
  ["straight", "Straight hypertrophy", "The same rep ranges and finishers for the whole block. No heavy phase."]];
export const hasStyles = (plan) => plan.focus === "hypertrophy" && (plan.phases || []).length === 2;
export const styleOf = (plan) => (plan.style === "straight" ? "straight" : "phased");
export function setStyle(b, style) { if (!hasStyles(b.plan)) return false; if (style === "straight") b.plan.style = "straight"; else delete b.plan.style; touch(b); return true; }
