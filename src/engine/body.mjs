// What the body model shows, worked out from the log. Pure functions: no screen, no storage.
// Every status comes with the numbers behind it, so nothing on the model has to be taken on trust.
//
// The rules, and where they come from:
//   Weekly sets   A set counts 1 for the muscle a lift is built around and 0.5 for a muscle that helps
//                 (Pelland et al. 2024: counting indirect sets as half fits muscle growth best).
//                 More weekly sets meant more growth, compared at under 5, 5 to 9, and 10 or more
//                 (Schoenfeld, Ogborn, Krieger 2017), with less added by each extra set.
//   Rebuilding    Muscle building runs about double its normal rate a day after a hard session and is close to
//                 normal by 36 hours (MacDougall et al. 1995).
//   Holding on    A third, even a ninth, of the usual work held muscle for 32 weeks in young adults (Bickel et al. 2011).
//   Sleep         One night without sleep cut muscle building by 18 percent (Lamon et al. 2021).
import { e1rm } from "./progression.mjs";
import { stalled, sinceBreak } from "./coach.mjs";

export const GROW_MIN = 5, GROW_GOOD = 10, GROW_HIGH = 20;
export const REBUILD_HOURS = 36, FADE_DAYS = 18;

// The muscles the model colours from your log, in the order the screen lists them.
export const UNITS = [
  ["chest_upper", "Upper chest"], ["chest", "Chest"],
  ["delt_front", "Front delts"], ["delt_side", "Side delts"], ["delt_rear", "Rear delts"],
  ["traps_upper", "Upper traps"], ["traps_mid", "Mid back"], ["lats", "Lats"],
  ["biceps", "Biceps"], ["triceps", "Triceps"], ["forearms", "Forearms"],
  ["abs", "Abs"], ["obliques", "Obliques"], ["erectors", "Lower back"], ["neck", "Neck"],
  ["glutes", "Glutes"], ["abductors", "Side glutes"], ["quads", "Quads"], ["hams", "Hamstrings"], ["adductors", "Adductors"], ["calves", "Calves"],
].map(([key, label]) => ({ key, label }));

export const STATUS = {
  growing: { label: "Growing", tone: "ok" },
  steady: { label: "Holding", tone: "hold" },
  stalled: { label: "Stalled", tone: "warn" },
  over: { label: "Overreaching", tone: "bad" },
  low: { label: "Under-dosed", tone: "low" },
  fading: { label: "Fading", tone: "fade" },
  starting: { label: "Starting", tone: "hold" },
  none: { label: "No data", tone: "none" },
};
// What needs a look first.
const RANK = { over: 0, stalled: 1, low: 2, fading: 3, growing: 4, steady: 5, starting: 6, none: 7 };

const DIRECT = { quadriceps: "quads", hamstrings: "hams", "lower back": "erectors", lats: "lats", biceps: "biceps", triceps: "triceps", forearms: "forearms", glutes: "glutes", abductors: "abductors", adductors: "adductors", calves: "calves", neck: "neck" };
const REAR = /rear|reverse\s*fl|back\s*fl|face\s*pull|pull[\s-]*apart|external\s*rotation|row\s*to\s*neck|bent[\s-]*over.*(lateral|raise)/i;
const SIDE = /lateral|\bside\b|upright\s*row|deltoid\s*raise|scaption|crucifix|iron\s*cross/i;
const PRESS = /press|jerk|push|handstand|thruster|log\s*lift/i;
const OBLIQUE = /oblique|twist|side\s*(bend|bridge|jackknife|plank)|wood\s*chop|windmill|russian|cross[\s-]*body|air\s*bike|bicycle|elbow\s*to\s*knee|pallof|landmine\s*180|heel\s*touch|judo\s*flip|cable\s*lift|figure\s*8|windshield/i;
const add = (o, k, v) => { o[k] = Math.min(1, Math.max(o[k] || 0, v)); };

/** How much one set of an exercise counts for each muscle on the model: { unit: 0..1 }. */
export function credits(ex) {
  const out = {}, name = ex.name || "", prim = ex.muscles || ex.primary_muscles || [], sec = ex.secondary || ex.secondary_muscles || [];
  const pushy = prim.some((m) => m === "chest" || m === "triceps"), pully = prim.some((m) => m === "lats" || m === "middle back" || m === "traps" || m === "biceps");
  const one = (m, w) => {
    if (DIRECT[m]) return add(out, DIRECT[m], w);
    if (m === "chest") {
      const pushup = /push[\s-]*up/i.test(name), incline = /incline/i.test(name), decline = /decline/i.test(name);
      // feet up on a push-up works the upper chest, hands up the lower: the reverse of a bench
      const upper = pushup ? decline : incline || /low\s*(cable|pulley)|low[\s-]*to[\s-]*high|reverse[\s-]*grip|guillotine|neck\s*press/i.test(name);
      const lower = pushup ? incline : decline || /dip|high[\s-]*to[\s-]*low/i.test(name);
      add(out, "chest", upper ? w * 0.5 : w); add(out, "chest_upper", upper ? w : lower ? w * 0.25 : w * 0.5);
    } else if (m === "shoulders") {
      if (w >= 1) {
        if (REAR.test(name)) { add(out, "delt_rear", w); add(out, "delt_side", w * 0.25); }
        else if (SIDE.test(name)) { add(out, "delt_side", w); add(out, "delt_front", w * 0.25); }
        else { add(out, "delt_front", w); if (PRESS.test(name)) add(out, "delt_side", w * 0.5); }
      } else if (pully && !pushy) add(out, "delt_rear", w);
      else add(out, "delt_front", w);
    } else if (m === "traps") { add(out, "traps_upper", w); add(out, "traps_mid", w * 0.5); }
    else if (m === "middle back") add(out, "traps_mid", w);
    else if (m === "abdominals") {
      if (OBLIQUE.test(name)) { add(out, "obliques", w); add(out, "abs", w * 0.5); } else { add(out, "abs", w); add(out, "obliques", w * 0.5); }
    }
  };
  prim.forEach((m) => one(m, 1));
  sec.forEach((m) => { if (!prim.includes(m)) one(m, 0.5); });
  return out;
}

const DAY = 86400000;
const dayOf = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (n) => Math.round(n * 10) / 10;

/** How one lift has been going: up, flat, stalled, down, or new (too few sessions to say). */
export function liftTrend(bests) {
  const n = bests.length;
  if (n < 3) return "new";
  const before = Math.max(...bests.slice(0, -2)), last2 = bests.slice(-2);
  if (n >= 4 && last2.every((b) => b < before * 0.95)) return "down";
  if (stalled(bests)) return "stalled";
  if (n === 3) return bests[2] > Math.max(bests[0], bests[1]) ? "up" : "flat";
  return "up";
}

/** Sleep, readiness and how sessions felt, over the last week. */
export function recoveryState({ health = [], activities = [], now = Date.now() }) {
  const today = dayOf(now), back = (n) => dayOf(now - n * DAY);
  const byDay = new Map();
  for (const h of health) { if (h.sleep_minutes) byDay.set(h.day, Math.max(byDay.get(h.day) || 0, h.sleep_minutes)); }
  const nights = (from, to) => [...byDay.entries()].filter(([d]) => d <= back(from) && d > back(to)).map(([, m]) => m);
  const recent = nights(0, 7), base = nights(7, 35);
  const sleep = recent.length >= 3 ? Math.round(avg(recent)) : null, sleepBase = base.length >= 5 ? Math.round(avg(base)) : null;
  const ready = health.filter((h) => h.readiness && h.day <= today && h.day > back(3)).map((h) => h.readiness);
  const readiness = ready.length ? Math.round(avg(ready)) : null;
  const rough = activities.filter((a) => a.domain === "strength" && a.checkin && a.checkin.rating <= 2 && new Date(a.started_at).getTime() > now - 7 * DAY).length;
  const reasons = [];
  if (sleep != null && sleep < 360) reasons.push(`sleep is averaging ${Math.floor(sleep / 60)}h ${sleep % 60}m`);
  else if (sleep != null && sleepBase && sleep < sleepBase * 0.85) reasons.push("sleep is down more than 15 percent on your usual");
  if (readiness != null && readiness < 65) reasons.push(`readiness is ${readiness}`);
  if (rough >= 2) reasons.push(`${rough} sessions felt rough this week`);
  // `sleep` needs three nights before it can flag anything. `sleepSeen` is what to show: the average of the nights there are.
  return { sleep, sleepSeen: recent.length ? Math.round(avg(recent)) : null, nights: recent.length, sleepBase, readiness, rough, poor: reasons.length > 0, reasons };
}

/**
 * The status of every muscle on the model.
 *   activities  finished sessions of any kind: { domain, started_at, efforts: [{ exercise_id, kind, weight, reps }], checkin }
 *   exerciseOf  (id) => { name, muscles, secondary, load_type }
 *   health      daily rows: { day, sleep_minutes, readiness, steps }
 *   easy        easy (deload) weeks: [{ from, to }] as yyyy-mm-dd
 *   now         ms
 */
export function bodyStatus({ activities = [], exerciseOf, health = [], easy = [], now = Date.now() }) {
  const lifts = activities.filter((a) => a.domain === "strength" && !a.open).sort((a, b) => a.started_at.localeCompare(b.started_at));
  const inEasy = (day) => easy.some((w) => day >= w.from && day <= w.to);
  const rec = recoveryState({ health, activities, now });
  const first = lifts.length ? new Date(lifts[0].started_at).getTime() : null;
  // The last four weeks, counted back from today. A week that was mostly an easy week is left out of the averages.
  const weeks = [0, 1, 2, 3].map((w) => {
    let easyDays = 0; for (let d = 0; d < 7; d++) if (inEasy(dayOf(now - (w * 7 + d) * DAY))) easyDays++;
    return { w, easy: easyDays >= 4, covered: first != null && first < now - w * 7 * DAY, sets: {} };
  });
  const U = {};
  for (const u of UNITS) U[u.key] = { key: u.key, label: u.label, sets7: 0, direct7: 0, last: null, lastSets: 0, days: new Set(), ever: false, lifts: new Map() };
  const hist = new Map();   // exercise -> [{ at, best, easy }]
  for (const a of lifts) {
    const t = new Date(a.started_at).getTime(), age = now - t, w = Math.floor(age / (7 * DAY)), day = dayOf(a.started_at), easyDay = inEasy(day);
    const per = new Map();   // exercise -> { sets, best }
    for (const e of a.efforts || []) {
      if (!e.exercise_id || !(e.kind === "work" || e.kind === "hold") || (e.reps == null && !e.duration_s)) continue;
      const p = per.get(e.exercise_id) || { sets: 0, best: 0 };
      p.sets++; if (e.reps != null) p.best = Math.max(p.best, e.weight ? e1rm(e.weight, e.reps) : e.reps);
      per.set(e.exercise_id, p);
    }
    const touched = {};
    for (const [id, p] of per) {
      const ex = exerciseOf(id), c = credits(ex);
      if (p.best > 0) { if (!hist.has(id)) hist.set(id, []); hist.get(id).push({ at: t, best: p.best, easy: easyDay }); }
      for (const [k, cw] of Object.entries(c)) {
        const u = U[k]; if (!u) continue;
        u.ever = true; touched[k] = (touched[k] || 0) + p.sets * cw;
        if (w >= 0 && w < 4) weeks[w].sets[k] = (weeks[w].sets[k] || 0) + p.sets * cw;
        if (w === 0 && cw >= 1) u.direct7 += p.sets;
        if (age < 28 * DAY && cw >= 1) { const L = u.lifts.get(id) || { id, name: ex.name, sets: 0 }; L.sets += p.sets; u.lifts.set(id, L); }
      }
    }
    for (const [k, s] of Object.entries(touched)) { if (s >= 1) { const u = U[k]; u.last = t; u.lastSets = s; if (age < 28 * DAY) u.days.add(day); } }
  }
  const trend = new Map();
  for (const [id, h] of hist) {
    const real = sinceBreak(h.filter((x) => !x.easy).map((x) => ({ t: x.at, best: x.best }))).slice(-8).map((x) => x.best);
    trend.set(id, { trend: liftTrend(real), best: real[real.length - 1] ?? null, first: real[0] ?? null, n: real.length });
  }
  const real = weeks.filter((w) => !w.easy && w.covered), inDeload = weeks[0].easy;
  const prev = weeks.slice(1).filter((w) => !w.easy && w.covered);
  const out = {};
  for (const u of UNITS) {
    const s = U[u.key], w0 = weeks[0].sets[u.key] || 0;
    const typical = real.length ? avg(real.map((w) => w.sets[u.key] || 0)) : 0;
    const before = prev.length >= 2 ? avg(prev.map((w) => w.sets[u.key] || 0)) : null;
    const daysSince = s.last == null ? null : Math.floor((now - s.last) / DAY), hours = s.last == null ? null : (now - s.last) / 3600000;
    const mine = [...s.lifts.values()].map((L) => ({ ...L, ...(trend.get(L.id) || { trend: "new" }) })).sort((a, b) => b.sets - a.sets);
    const judged = mine.filter((L) => L.trend !== "new"), tot = judged.reduce((n, L) => n + L.sets, 0) || 1;
    const share = (t) => judged.filter((L) => t.includes(L.trend)).reduce((n, L) => n + L.sets, 0) / tot;
    const up = share(["up"]), stuck = share(["stalled", "down"]), down = share(["down"]);
    let status, why = [];
    const setsTxt = `${round1(typical)} sets a week`;
    if (!s.ever) { status = "none"; why.push("Nothing logged for it yet."); }
    else if (daysSince != null && daysSince >= FADE_DAYS) { status = "fading"; why.push(`Last trained ${daysSince} days ago.`); }
    else if (lifts.length < 3) { status = "starting"; why.push("Early days. Statuses get sharper after two weeks of sessions."); }
    else if (((before != null && w0 >= Math.max(12, before * 1.5)) || w0 >= 28) && (down >= 0.34 || rec.poor)) {
      status = "over";
      why.push(before != null && w0 >= before * 1.5 ? `${round1(w0)} sets in the last 7 days, up from about ${round1(before)} a week.` : `${round1(w0)} sets in the last 7 days.`);
      if (down >= 0.34) why.push("Its lifts dropped in the last two sessions.");
      if (rec.poor) why.push(`Recovery is short: ${rec.reasons.join(", ")}.`);
    }
    else if (judged.length && stuck >= 0.5 && typical >= GROW_MIN - 1) { status = "stalled"; why.push(`Its main lifts have not beaten their best in three sessions, on ${setsTxt}.`); if (rec.poor) why.push(`Recovery is short: ${rec.reasons.join(", ")}.`); }
    else if (typical < GROW_MIN) { status = "low"; why.push(`About ${setsTxt} reach it${s.lifts.size ? "" : ", all from lifts aimed at other muscles"}. Growth usually takes ${GROW_MIN} or more.`); }
    else if (judged.length && up >= 0.5) { status = "growing"; why.push(`${setsTxt}, and its lifts are going up.`); }
    else { status = "steady"; why.push(judged.length ? `${setsTxt}. Its lifts are level.` : mine.length ? `${setsTxt}. Too few sessions on its lifts to call a trend yet.` : `${setsTxt}, all from lifts aimed at other muscles, so there is no lift of its own to judge.`); }
    // The other lens: is it still rebuilding from the last session?
    const window = rec.poor ? 48 : REBUILD_HOURS;
    const fresh = hours == null ? "none" : hours < window ? "rebuilding" : daysSince >= FADE_DAYS ? "fading" : daysSince >= 7 ? "rested" : "ready";
    out[u.key] = {
      key: u.key, label: u.label, status, why, fresh, hours: hours == null ? null : Math.round(hours), daysSince,
      sets7: round1(w0), typical: round1(typical), direct7: s.direct7, lastSets: round1(s.lastSets), perWeek: round1(s.days.size / Math.max(1, weeks.filter((w) => w.covered).length)),
      lifts: mine.slice(0, 4).map((L) => ({ id: L.id, name: L.name, trend: L.trend, best: L.best ?? null, first: L.first ?? null, sets: L.sets })),
    };
  }
  const order = UNITS.map((u) => u.key).sort((a, b) => RANK[out[a].status] - RANK[out[b].status] || out[b].typical - out[a].typical);
  const count = {}; for (const k of order) count[out[k].status] = (count[out[k].status] || 0) + 1;
  return { units: out, order, count, recovery: rec, sessions: lifts.length, deload: inDeload, weeks: real.length };
}

/** One line on what to do next for a muscle. */
export function nextStep(u, rec) {
  const short = rec && rec.poor;
  switch (u.status) {
    case "growing": return "Keep going. Add a rep, or a little weight when you reach the top of the range.";
    case "steady": return u.typical < GROW_GOOD ? "The simplest lever is volume: one or two more hard sets a week." : "Volume is there. Take the last set closer to failure, or swap in a fresh variation.";
    case "stalled": return short ? "Fix recovery first: sleep, then an easier week if it stays stuck." : u.typical >= GROW_HIGH ? "Plenty of volume already. Take an easier week, then come back to it." : "Change one thing: a new variation, two more hard sets a week, or an easier week.";
    case "over": return "Hold the sets where they are this week, sleep, and let it catch up before adding more.";
    case "low": return `Add ${Math.max(2, Math.ceil(GROW_MIN - u.typical))} or more direct sets a week to start it growing.`;
    case "fading": return "One hard session a week is enough to hold what you built.";
    case "starting": return "Keep logging. Two weeks of sessions is enough to start reading trends.";
    default: return "Log a lift that trains it and it lights up here.";
  }
}

/**
 * The organ systems: what your week did for each. Guidance levels, not diagnoses.
 *   cardio: 150 minutes a week of moderate work, or 75 of hard, counts as on target (WHO 2020).
 *   steps: risk keeps falling up to about 8,000 to 10,000 a day under 60, 6,000 to 8,000 over (Paluch et al. 2022).
 *   sleep: 7 hours or more (AASM and Sleep Research Society 2015).
 *   lifting: 2 or more days a week (WHO 2020).
 */
export function systemStatus({ activities = [], health = [], now = Date.now(), age = null }) {
  const since = (n) => now - n * DAY, t = (a) => new Date(a.started_at).getTime();
  const done = activities.filter((a) => !a.open);
  let easy = 0, hard = 0;
  for (const a of done) {
    if (a.domain !== "cardio" || t(a) < since(7)) continue;
    const mins = Math.round((a.duration_s || 0) / 60), z = Math.max(0, ...(a.efforts || []).map((e) => e.hr_zone || 0)) || 2;
    if (z >= 3) hard += mins; else easy += mins;
  }
  const points = easy + hard * 2;   // a hard minute counts double, as in the guideline
  const liftDays = new Set(done.filter((a) => a.domain === "strength" && t(a) >= since(28)).map((a) => dayOf(a.started_at))).size / 4;
  const heat = done.filter((a) => a.domain === "recovery" && t(a) >= since(7));
  const kind = (a) => String(((a.efforts || [])[0] || {}).extra?.type || a.title || "");
  const hot = heat.filter((a) => /sauna|steam|hot/i.test(kind(a))), cold = heat.filter((a) => /cold|contrast/i.test(kind(a)));
  const hotMin = hot.reduce((n, a) => n + Math.round((a.duration_s || 0) / 60), 0);
  const stepDays = new Map();
  for (const h of health) if (h.steps && h.day > dayOf(since(7))) stepDays.set(h.day, Math.max(stepDays.get(h.day) || 0, h.steps));
  for (const a of done) if (a.domain === "walking" && t(a) >= since(7)) { const n = ((a.efforts || [])[0] || {}).steps || 0, d = dayOf(a.started_at); if (n) stepDays.set(d, Math.max(stepDays.get(d) || 0, n)); }
  const steps = stepDays.size ? Math.round(avg([...stepDays.values()])) : null;
  const rec = recoveryState({ health, activities, now });
  const stepGoal = age != null && age >= 60 ? 6000 : 8000;
  const level = (v, good, some) => (v == null ? "none" : v >= good ? "good" : v >= some ? "some" : "low");
  const rhr = health.filter((h) => h.resting_hr && h.day > dayOf(since(7))).map((h) => h.resting_hr);
  return {
    cardio: { easy, hard, points, level: easy + hard === 0 ? "none" : level(points, 150, 60) },
    lifting: { perWeek: Math.round(liftDays * 10) / 10, level: liftDays === 0 ? "none" : level(liftDays, 2, 1) },
    steps: { avg: steps, days: stepDays.size, goal: stepGoal, level: level(steps, stepGoal, stepGoal * 0.6) },
    sleep: { minutes: rec.sleepSeen, nights: rec.nights, level: level(rec.sleepSeen, 420, 360) },
    heat: { sessions: hot.length, minutes: hotMin, cold: cold.length, level: hot.length ? (hot.length >= 2 ? "good" : "some") : "none" },
    restingHr: rhr.length ? Math.round(avg(rhr)) : null,
    recovery: rec,
  };
}
