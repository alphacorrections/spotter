// Trends: every lift and muscle over time, and what the numbers suggest changing. Pure functions: no screen, no storage.
//
// How a muscle gets one line when its lifts use different weights (and get swapped in and out):
//   each lift is measured against itself, and the muscle moves by the average change of the lifts in use that week.
//   A lift joining or leaving never moves the line. An easy week never moves it.
// Strength is the best set of a session as an estimated one-rep max (Epley). Endurance is weight times reps per set:
// how much work you get through before a set is done.
import { e1rm } from "./progression.mjs";
import { stalled, sinceBreak } from "./coach.mjs";
import { credits, recoveryState, GROW_MIN, GROW_GOOD, GROW_HIGH } from "./body.mjs";

const DAY = 86400000, WEEK = 7 * DAY;
export const GROUPS = [
  ["chest", "Chest", ["chest", "chest_upper"]], ["back", "Back", ["lats", "traps_mid", "traps_upper", "erectors"]], ["shoulders", "Shoulders", ["delt_front", "delt_side", "delt_rear"]],
  ["biceps", "Biceps", ["biceps"]], ["triceps", "Triceps", ["triceps"]], ["quads", "Quads", ["quads"]], ["hams", "Hamstrings", ["hams"]],
  ["glutes", "Glutes and hips", ["glutes", "abductors", "adductors"]], ["calves", "Calves", ["calves"]], ["core", "Core", ["abs", "obliques"]],
].map(([key, label, units]) => ({ key, label, units }));
export const groupName = (k) => (GROUPS.find((g) => g.key === k) || {}).label || k;

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const med = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (n) => Math.round(n * 10) / 10;
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const pct = (log) => (Math.exp(log) - 1) * 100;

/** How much one set of a lift counts for each muscle group: { chest: 1, triceps: 0.5 }. */
export function groupCredits(ex) {
  const c = credits(ex), out = {};
  for (const g of GROUPS) { const m = Math.max(0, ...g.units.map((u) => c[u] || 0)); if (m >= 0.5) out[g.key] = m >= 1 ? 1 : 0.5; }
  return out;
}

/** Up, stalled, down, back (under its best but climbing) or new, from the sessions since the last break. */
export function trendOf(points) {
  const run = sinceBreak(points).slice(-8).map((p) => p.best), n = run.length;
  if (n < 4) return "new";
  const before = Math.max(...run.slice(0, -2));
  const rising = run[n - 1] > run[n - 2];
  if (run.slice(-2).every((b) => b < before * 0.95)) return rising && run[n - 2] >= run[n - 3] ? "back" : "down";   // two sessions of climbing: on its way back
  return stalled(run) ? (rising && run[n - 2] > run[n - 3] ? "back" : "stalled") : "up";
}

/**
 * Work everything out once.
 *   activities  every finished session: { domain, started_at, duration_s, efforts: [{ exercise_id, kind, weight, reps, duration_s, logged_at }], checkin }
 *   exerciseOf  (id) => { name, muscles, secondary }
 *   easy        easy weeks: [{ from, to }]    body: [{ kind, measured_on, value, unit }]    health: daily rows
 * Weeks are 7-day steps counted back from now, so the newest is always a full week.
 */
export function buildTrends({ activities = [], exerciseOf, easy = [], health = [], body = [], now = Date.now() }) {
  const inEasy = (d) => easy.some((w) => d >= w.from && d <= w.to);
  const gym = activities.filter((a) => a.domain === "strength" && !a.open).sort((a, b) => a.started_at.localeCompare(b.started_at));
  const T = (a) => new Date(a.started_at).getTime();
  const others = activities.filter((a) => !a.open), t0 = others.length ? Math.min(...others.map(T)) : now;
  const W = Math.max(1, Math.min(260, Math.ceil((now - t0) / WEEK + 1e-9)));
  const wk = (t) => W - 1 - Math.floor((now - t) / WEEK);                                    // 0 is the oldest week, W-1 the newest
  const weeks = Array.from({ length: W }, (_, i) => ({ i, end: now - (W - 1 - i) * WEEK, sets: {}, days: {}, total: 0, blind: 0, cardio: 0, easy: false }));
  for (const w of weeks) { let n = 0; for (let d = 0; d < 7; d++) if (inEasy(dayOf(w.end - d * DAY))) n++; w.easy = n >= 4; }

  const lifts = new Map(), gaps = [], uncounted = new Map();
  for (const a of gym) {
    const t = T(a), i = wk(t), day = dayOf(t), easyDay = inEasy(day), per = new Map(); if (i < 0) continue;
    for (const e of a.efforts || []) {
      if (!e.exercise_id || !(e.kind === "work" || e.kind === "hold") || (e.reps == null && !e.duration_s)) continue;
      if (!per.has(e.exercise_id)) per.set(e.exercise_id, []); per.get(e.exercise_id).push(e);
    }
    for (const [id, es] of per) {
      if (!lifts.has(id)) { const x = exerciseOf(id); lifts.set(id, { id, name: x.name, credits: groupCredits(x), points: [] }); }
      const L = lifts.get(id), known = Object.keys(L.credits).length > 0;
      if (!known) uncounted.set(id, Math.max(t, uncounted.get(id) || 0));
      weeks[i].total += es.length; if (!known) weeks[i].blind += es.length;
      L.points.push({ t, day, i, easy: easyDay, sets: es.length, ...read(es) });
      for (const [g, c] of Object.entries(L.credits)) { weeks[i].sets[g] = (weeks[i].sets[g] || 0) + es.length * c; if (c >= 1) (weeks[i].days[g] ||= new Set()).add(day); }
      // Rest, from when sets were ticked off. Sets ticked in a batch afterwards (seconds apart) say nothing, so they are left out.
      const ts = es.map((e) => Date.parse(e.logged_at || "")).filter((x) => x);
      if (now - t < 28 * DAY) for (let k = 1; k < ts.length; k++) { const s = (ts[k] - ts[k - 1]) / 1000; if (s >= 40 && s <= 600) gaps.push(s - 35); }
    }
  }
  for (const a of others) if (a.domain === "cardio") { const i = wk(T(a)); if (i >= 0) weeks[i].cardio += Math.round((a.duration_s || 0) / 60); }

  // Each lift against itself. A jump of more than a third between sessions is a different machine or a different way
  // of logging it, not a change in you, so the line restarts there.
  for (const L of lifts.values()) {
    let s = 0, e = 0, prev = null, seg = 0;
    for (const p of L.points) {
      if (p.easy) { p.s = s; p.e = e; p.seg = seg; continue; }
      if (prev) { if (isBreak(prev, p)) seg++; else { s += Math.log(power(p) / power(prev)); e += Math.log(p.work / prev.work); } }
      p.s = s; p.e = e; p.seg = seg; prev = p;
    }
    L.real = L.points.filter((p) => !p.easy); L.trend = trendOf(L.real); L.last = L.points[L.points.length - 1].t;
    // where the lift stood at the end of each week, carried forward while it is in use
    L.at = new Array(W).fill(null);
    for (const p of L.real) { const c = L.at[p.i]; if (!c || p.s >= c.s) L.at[p.i] = { s: p.s, e: p.e, t: p.t }; }
    for (let i = 1; i < W; i++) if (!L.at[i] && L.at[i - 1] && weeks[i].end - L.at[i - 1].t < 5 * WEEK) L.at[i] = L.at[i - 1];
  }

  const groups = {};
  const index = (list, key) => {
    const out = new Array(W).fill(null); let v = 0, on = false;
    for (let i = 0; i < W; i++) {
      const both = i ? list.filter((L) => L.at[i] && L.at[i - 1]) : [];
      if (both.length) v += avg(both.map((L) => L.at[i][key] - L.at[i - 1][key]));
      if (list.some((L) => L.at[i])) on = true;
      if (on && list.some((L) => L.at[i])) out[i] = v;
    }
    return out;
  };
  for (const g of GROUPS) {
    const list = [...lifts.values()].filter((L) => L.credits[g.key] >= 1 && L.real.length >= 2);
    const recent = list.filter((L) => now - L.last < 28 * DAY);
    groups[g.key] = { key: g.key, label: g.label, strength: index(list.filter((L) => L.real.some((p) => p.mode !== "secs")), "s"), endurance: index(list, "e"), sets: weeks.map((w) => r1(w.sets[g.key] || 0)), lifts: recent, all: list };
  }
  // Everything together: the average of the muscles, so five arm lifts do not outvote one squat.
  const mean = (key) => { const out = new Array(W).fill(null); let v = 0; for (let i = 0; i < W; i++) { const gs = Object.values(groups).filter((g) => g[key][i] != null); if (!gs.length) continue; const ch = i ? gs.filter((g) => g[key][i - 1] != null).map((g) => g[key][i] - g[key][i - 1]) : []; if (ch.length) v += avg(ch); out[i] = v; } return out; };
  const all = { key: "all", label: "Overall", strength: mean("strength"), endurance: mean("endurance"), sets: weeks.map((w) => w.total) };

  // The last four normal weeks: what you usually do.
  const usual = weeks.slice(-4).filter((w) => !w.easy && w.total > 0);
  for (const g of Object.values(groups)) {
    g.typical = usual.length ? r1(avg(usual.map((w) => w.sets[g.key] || 0))) : 0;
    g.days = usual.length ? r1(avg(usual.map((w) => (w.days[g.key] ? w.days[g.key].size : 0)))) : 0;
    g.ch4 = change(g.strength, 4); g.ch12 = change(g.strength, 12); g.en4 = change(g.endurance, 4);
    const j = g.lifts.filter((L) => L.trend !== "new"), stuck = j.filter((L) => L.trend === "stalled" || L.trend === "down"), down = j.filter((L) => L.trend === "down");
    g.judged = j.length; g.stuck = stuck; g.down = down;
    g.status = !g.all.length ? "none" : !g.lifts.length ? "away" : !j.length ? "early" : down.length * 2 >= j.length && (g.ch4 ?? -1) < 0 ? "down" : stuck.length * 2 >= j.length && (g.ch4 ?? 0) < 2 ? "flat" : (g.ch4 ?? 0) >= 1 ? "up" : (g.ch4 ?? 0) <= -3 ? "dip" : "level";
  }
  all.ch4 = change(all.strength, 4); all.ch12 = change(all.strength, 12); all.en4 = change(all.endurance, 4);

  return { now, weeks, lifts, groups, all, usual: usual.length, blind: usual.length ? usual.reduce((n, w) => n + w.blind, 0) / usual.reduce((n, w) => n + w.total, 0) : 0, sessions: gym.length, rest: gaps.length >= 12 ? Math.round(med(gaps)) : null,
    uncounted: [...uncounted].filter(([, t]) => now - t < 42 * DAY).map(([id]) => ({ id, name: lifts.get(id).name })), weight: weightTrend(body, now), recovery: recoveryState({ health, activities, now }) };
}
function read(es) {
  const loaded = es.filter((e) => e.weight > 0 && e.reps > 0);
  if (loaded.length) { const top = loaded.reduce((m, e) => (e1rm(e.weight, e.reps) > e1rm(m.weight, m.reps) ? e : m)); return { mode: "load", best: Math.max(1, e1rm(+top.weight, +top.reps)), work: Math.max(1, avg(loaded.map((e) => e.weight * e.reps))), top: { weight: +top.weight, reps: +top.reps } }; }
  const reps = es.filter((e) => e.reps > 0);
  if (reps.length) { const b = Math.max(...reps.map((e) => +e.reps)); return { mode: "reps", best: b, work: Math.max(1, avg(reps.map((e) => +e.reps))), top: { reps: b } }; }
  const s = Math.max(1, ...es.map((e) => +e.duration_s || 0)); return { mode: "secs", best: s, work: Math.max(1, avg(es.map((e) => +e.duration_s || 0))), top: { secs: s } };
}
// What a set says about strength. Going from 10 body-weight reps to 20 is not twice the strength, so reps go through the
// same one-rep-max sum as weights do. A hold says nothing about it.
const power = (p) => (p.mode === "load" ? p.best : p.mode === "reps" ? 1 + p.best / 30 : 1);
const isBreak = (a, b) => a.mode !== b.mode || (b.mode === "load" && (b.best > a.best * 1.35 || b.best < a.best * 0.65));
/** Percent change over the last n weeks, or null if the line is not that long. */
export function change(line, n) { const b = line[line.length - 1], a = line[line.length - 1 - n]; return a == null || b == null ? null : r1(pct(b - a)); }

function weightTrend(body, now) {
  const ws = body.filter((b) => b.kind === "weight").map((b) => ({ t: Date.parse(b.measured_on + "T12:00"), v: b.unit === "kg" ? b.value * 2.2046 : +b.value })).filter((x) => now - x.t < 42 * DAY).sort((a, b) => a.t - b.t);
  if (ws.length < 3 || ws[ws.length - 1].t - ws[0].t < 13 * DAY || now - ws[ws.length - 1].t > 14 * DAY) return null;
  const mx = avg(ws.map((w) => w.t)), my = avg(ws.map((w) => w.v)), sl = ws.reduce((n, w) => n + (w.t - mx) * (w.v - my), 0) / ws.reduce((n, w) => n + (w.t - mx) ** 2, 0);
  return { perWeek: Math.round((sl * WEEK / my) * 1000) / 10, n: ws.length };
}

const names = (ls, n = 3) => { const a = ls.slice(0, n).map((L) => L.name), more = ls.length - n; return more > 0 ? `${a.join(", ")} and ${more} more` : a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || ""; };
const sgn = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) + "%";
const over = (n, k) => (n == null ? "" : `Strength ${n === 0 ? "level" : sgn(n)} over ${k} weeks. `);

/**
 * What stands out, most useful first. Each one: { id, tone: bad|warn|low|ok|info, title, seen (the numbers), why (likely cause),
 * tip (what to try), src: [keys of studies], fix: { type, group, lift } | null }. `fix` is a kind of change; the app turns it into real plan edits.
 *   easyNow  an easy week is running, so nothing is judged
 */
export function findings(T, { easyNow = false } = {}) {
  const out = [], gs = Object.values(T.groups), push = (f) => out.push({ src: [], fix: null, ...f });
  if (T.sessions < 4) return out;
  const wt = T.weight, cutting = wt && wt.perWeek <= -0.4, rec = T.recovery, short = rec && rec.poor ? `Recovery is short: ${rec.reasons.join(", ")}.` : "";
  const active = [...T.lifts.values()].filter((L) => T.now - L.last < 21 * DAY && L.trend !== "new"), dropped = active.filter((L) => L.trend === "down");
  const blind = T.blind >= 0.1;   // a tenth or more of the sets have no muscle: set counts are too low to give advice on
  const systemic = !easyNow && dropped.length >= 3 && dropped.length >= active.length * 0.4 && new Set(dropped.flatMap((L) => Object.keys(L.credits).filter((g) => L.credits[g] >= 1))).size >= 2;
  if (systemic) push({ id: "all:down", tone: "bad", title: "Several lifts dropped together", seen: `${dropped.length} of ${active.length} lifts are more than 5% under their best, two sessions running: ${names(dropped)}.`,
    why: `When unrelated lifts fall at once it is usually tiredness, food or sleep, not one muscle. ${short}${cutting ? ` You are also losing ${Math.abs(wt.perWeek)}% of body weight a week.` : ""}`.trim(),
    tip: "Take one easy week, sleep, then pick up where you left off. It clears tiredness. It will not add strength by itself, so only use it when you need it.", src: ["deload", ...(cutting ? ["deficit"] : [])], fix: { type: "easy" } });
  if (!easyNow) for (const g of gs.filter((x) => x.status === "down" || x.status === "flat")) {
    if (systemic && g.status === "down") continue;
    const down = g.status === "down", ls = down && g.down.length ? g.down : g.stuck, n = g.typical;
    const f = { id: "g:" + g.key, tone: down ? "bad" : "warn", group: g.key, title: `${g.label} ${/s$/.test(g.label) || g.key === "glutes" ? (down ? "are slipping" : "have levelled off") : down ? "is slipping" : "has levelled off"}`,
      seen: `${over(g.ch4, 4)}${names(ls)} ${ls.length > 1 ? "are" : "is"} ${down ? "more than 5% under the best, two sessions running" : "without a new best in three sessions"}. About ${n} sets a week.` };
    if (cutting && !down) Object.assign(f, { tone: "info", why: `You are losing about ${Math.abs(wt.perWeek)}% of body weight a week. Holding strength while losing weight is a good result.`, tip: "Keep the weights where they are and keep protein up. New bests usually wait until you are eating at maintenance.", src: ["deficit"] });
    else if (short) Object.assign(f, { why: short, tip: "Fix that before changing the plan. More sets on short recovery tends to dig the hole deeper.", src: ["sleep"] });
    else if (T.rest != null && T.rest < 70) Object.assign(f, { why: `You rest about ${T.rest} seconds between sets of the same lift. Short rests cut the reps you get in later sets.`, tip: "Rest 90 seconds or more on these. Past about 90 there is little more to gain.", src: ["rest"], fix: { type: "rest" } });
    else if (n < GROW_GOOD && blind) Object.assign(f, { why: `Only ${n} sets a week show up, but some of your lifts have no muscles set, so the real number may be higher.`, tip: "Have Coach look those lifts up first. Then this can tell whether you need more sets.", src: ["sets"], fix: { type: "lookup", lift: T.uncounted[0]?.id } });
    else if (n < GROW_GOOD) Object.assign(f, { why: `${n} sets a week is on the low side for growth. The clearest gains show up at ${GROW_GOOD} or more.`, tip: "Add one set to one or two of its lifts, then give it three weeks.", src: ["sets"], fix: { type: "sets", group: g.key, by: 1 } });
    else if (n > GROW_HIGH) Object.assign(f, { why: `${n} sets a week is already past where extra sets stop paying for most muscles.`, tip: "Drop a set from one or two of its lifts and push the rest harder.", src: ["high"], fix: { type: "sets", group: g.key, by: -1 } });
    else { const L = [...ls].sort((a, b) => b.real.length - a.real.length)[0], long = L && sinceBreak(L.real).length >= 6; Object.assign(f, { why: `${n} sets a week is enough, so volume is probably not the problem.${long ? ` ${L.name} has run ${L.real.length} sessions.` : ""}`, tip: long ? `Swap ${L.name} for a close cousin for a few weeks and keep the others the same. Changing one lift on purpose can help. Changing everything often sets you back.` : "Drop the weight about 10% and build the reps back up, or move this lift earlier in the day while you are fresh.", src: ["vary"], fix: long ? { type: "swap", group: g.key, lift: L.id } : null }); }
    push(f);
  }
  const low = gs.filter((g) => g.all.length && g.typical < GROW_MIN && g.status !== "none" && g.status !== "down" && g.status !== "flat").sort((a, b) => a.typical - b.typical);
  if (!easyNow && !blind && T.usual >= 2 && low.length) push({ id: "low:" + low[0].key, tone: "low", group: low[0].key, title: low.length > 1 ? `${low[0].label} and ${low[1].label.toLowerCase()} are getting little work` : `${low[0].label} ${/s$/.test(low[0].label) ? "are" : "is"} getting little work`,
    seen: low.slice(0, 3).map((g) => `${g.label}: about ${g.typical} sets a week`).join(". ") + ".", why: `Under ${GROW_MIN} weekly sets is usually enough to hold a muscle, not to grow it.`, tip: `If you want ${low[0].label.toLowerCase()} to grow, add two sets a week. If not, leave it: this is a choice, not a fault.`, src: ["sets", "hold"], fix: { type: "sets", group: low[0].key, by: 1 } });
  if (T.weeks.length >= 5) {
    const c = T.weeks.slice(-3).reduce((n, w) => n + w.cardio, 0), was = T.weeks.slice(0, -3).some((w) => w.cardio > 0);
    if (was && c / 3 < 20) push({ id: "cardio", tone: "low", title: "Cardio has dropped off", seen: `${c ? `${c} minutes` : "None logged"} in the last three weeks.`, why: "Your heart and lungs need their own work. Lifting covers little of it.", tip: "Two or three easy 20 to 30 minute sessions a week is a good restart. It does not hold back muscle or strength.", src: ["who", "mix"] });
  }
  const best = gs.filter((g) => g.status === "up" && (g.ch12 ?? g.ch4) >= 3).sort((a, b) => (b.ch12 ?? b.ch4) - (a.ch12 ?? a.ch4))[0];
  if (best) push({ id: "win:" + best.key, tone: "ok", group: best.key, title: `${best.label} ${/s$/.test(best.label) ? "are" : "is"} your fastest mover`, seen: `Strength ${sgn(best.ch12 ?? best.ch4)} over ${best.ch12 != null ? 12 : 4} weeks on about ${best.typical} sets a week.`, why: "Whatever you are doing here is working.", tip: "Leave it alone while it climbs." });
  if (T.uncounted.length) push({ id: "uncounted", tone: blind ? "warn" : "info", title: `${T.uncounted.length} of your lifts ${T.uncounted.length === 1 ? "isn't" : "aren't"} counted`, seen: `${names(T.uncounted, 4)}. They have no muscles set, so their sets are missing from every muscle here.`, why: "", tip: "Have Coach look them up and they count from their first set.", fix: { type: "lookup", lift: T.uncounted[0].id } });
  const rank = { bad: 0, warn: 1, low: 2, info: 3, ok: 4 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** The short version Coach is sent. Build T with no health rows: wearable data must never go to an AI model. */
export function digest(T) {
  if (T.sessions < 4) return null;
  const L = (x) => ({ lift: x.name, id: x.id, trend: x.trend, sessions: x.real.length, best: sinceBreak(x.real).slice(-6).map((p) => p.best) });
  return { note: "strength and endurance are % change; setsPerWeek and daysPerWeek are the usual over the last 4 normal weeks; best is estimated 1RM (or reps) per session, oldest first", overall: { strength4wk: T.all.ch4, strength12wk: T.all.ch12, endurance4wk: T.all.en4 },
    groups: Object.values(T.groups).filter((g) => g.all.length).map((g) => ({ group: g.label, status: g.status, strength4wk: g.ch4, strength12wk: g.ch12, endurance4wk: g.en4, setsPerWeek: g.typical, daysPerWeek: g.days, lifts: g.lifts.slice(0, 4).map(L) })),
    restSeconds: T.rest, bodyWeightPercentPerWeek: T.weight ? T.weight.perWeek : null, cardioMinutesLast4Weeks: T.weeks.slice(-4).map((w) => w.cardio), liftsWithNoMusclesSet: T.uncounted.map((x) => x.name) };
}
