import test from "node:test";
import assert from "node:assert/strict";
import { buildTrends, findings, digest, groupCredits, trendOf, change } from "../../src/engine/trends.mjs";
import { sinceBreak } from "../../src/engine/coach.mjs";

const NOW = Date.parse("2026-12-30T17:00:00Z"), DAY = 864e5;
const LIB = {
  bench: { name: "Bench", muscles: ["chest"], secondary: ["triceps"] }, fly: { name: "Fly", muscles: ["chest"], secondary: [] },
  row: { name: "Row", muscles: ["lats"], secondary: ["biceps"] }, squat: { name: "Squat", muscles: ["quads"], secondary: ["glutes"] },
  pushup: { name: "Push up", muscles: ["chest"], secondary: [] }, mystery: { name: "Mystery", muscles: [], secondary: [] },
};
const exerciseOf = (id) => ({ id, ...LIB[id] });
const sess = (ago, lifts, gap = 120) => { const t = NOW - ago * DAY; let k = 0; return { id: "a" + ago, domain: "strength", started_at: new Date(t).toISOString(), efforts: Object.entries(lifts).flatMap(([id, [w, r, n = 3]]) => Array.from({ length: n }, () => ({ exercise_id: id, kind: "work", weight: w, reps: r, logged_at: new Date(t + k++ * gap * 1000).toISOString() }))) }; };
const run = (activities, more = {}) => buildTrends({ activities, exerciseOf, now: NOW, ...more });
/** One lift trained twice a week with these weights, newest last. */
const course = (id, ws, reps = 8, n = 3) => ws.map((w, i) => sess((ws.length - 1 - i) * 3.5 + 0.5, { [id]: [w, reps, n] }));

test("muscle credit: full for the target, half for a helper", () => {
  const c = groupCredits(exerciseOf("bench")); assert.equal(c.chest, 1); assert.equal(c.triceps, 0.5); assert.equal(c.quads, undefined);
});
test("sinceBreak restarts after time off and after a big jump, not after normal progress", () => {
  const p = (d, best) => ({ t: d * DAY, best });
  assert.equal(sinceBreak([p(0, 100), p(4, 105), p(8, 110)]).length, 3);
  assert.equal(sinceBreak([p(0, 100), p(4, 105), p(30, 90), p(34, 95)]).length, 2);
  assert.equal(sinceBreak([p(0, 80), p(4, 80), p(8, 38), p(12, 40)]).length, 2);
  assert.equal(sinceBreak([p(0, 6), p(4, 9)]).length, 2, "a few body-weight reps is not a machine change");
});
test("trendOf: up, stalled, down, on the way back, new", () => {
  const t = (...b) => trendOf(b.map((best, i) => ({ t: i * 4 * DAY, best })));
  assert.equal(t(100, 102, 104, 106), "up"); assert.equal(t(100, 110, 108, 109, 107), "stalled");
  assert.equal(t(100, 110, 108, 100, 98), "down"); assert.equal(t(110, 111, 96, 100, 104), "back"); assert.equal(t(100, 101), "new");
});
test("a machine change does not move the muscle line", () => {
  const T = run(course("fly", [100, 102, 104, 50, 51, 52])), L = T.lifts.get("fly");
  assert.equal(L.points[3].seg, 1); const last = T.groups.chest.strength.at(-1);
  assert.ok(Math.abs(Math.exp(last) - (104 / 100) * (52 / 50)) < 0.03, String(Math.exp(last)));
});
test("a new lift joining does not move the line", () => {
  const a = course("bench", [200, 200, 200, 200, 200, 200]); a.slice(-2).forEach((x) => x.efforts.push(...sess(0, { fly: [30, 12] }).efforts));
  assert.equal(Math.round(change(run(a).groups.chest.strength, 2) * 10), 0);
});
test("an easy week is left out of strength and out of usual sets", () => {
  const ws = [200, 205, 210, 215, 100, 100], d = (n) => new Date(NOW - n * DAY).toISOString().slice(0, 10);
  const T = run(course("bench", ws), { easy: [{ from: d(6), to: d(-1) }] });
  assert.equal(T.weeks.at(-1).easy, true); assert.ok(T.groups.chest.strength.at(-1) > 0.04); assert.equal(T.lifts.get("bench").trend, "up");
});
test("body-weight reps count as strength without exploding", () => {
  const T = run([sess(8, { pushup: [null, 10] }), sess(1, { pushup: [null, 12] })]); const g = change(T.groups.chest.strength, 1); assert.ok(g > 3 && g < 8, String(g));
});
test("too little to say anything", () => { const T = run([sess(1, { bench: [200, 8] })]); assert.deepEqual(findings(T), []); assert.equal(digest(T), null); assert.equal(run([]).sessions, 0); });

const flat = [200, 205, 210, 210, 205, 210, 205, 210];
test("plateau on low volume suggests more sets", () => {
  const f = findings(run(course("bench", flat))).find((x) => x.id === "g:chest"); assert.equal(f.tone, "warn"); assert.deepEqual(f.fix, { type: "sets", group: "chest", by: 1 }); assert.deepEqual(f.src, ["sets"]);
});
test("plateau on enough volume suggests swapping the stalled lift, on too much suggests fewer sets", () => {
  assert.equal(findings(run(course("bench", flat, 8, 7))).find((x) => x.id === "g:chest").fix.type, "swap");
  assert.equal(findings(run(course("bench", flat, 8, 12))).find((x) => x.id === "g:chest").fix.by, -1);
});
test("short rests are blamed before volume; sets ticked off in a batch are ignored", () => {
  const s = (gap) => flat.map((w, i) => sess((flat.length - 1 - i) * 3.5 + 0.5, { bench: [w, 8, 4] }, gap));
  assert.equal(findings(run(s(80))).find((x) => x.id === "g:chest").fix.type, "rest"); assert.equal(run(s(3)).rest, null);
});
test("losing weight turns a plateau into good news, with nothing to fix", () => {
  const body = [28, 21, 14, 7, 1].map((d, i) => ({ kind: "weight", unit: "lb", value: 190 - i * 1.5, measured_on: new Date(NOW - d * DAY).toISOString().slice(0, 10) }));
  const f = findings(run(course("bench", flat), { body })).find((x) => x.id === "g:chest"); assert.equal(f.tone, "info"); assert.equal(f.fix, null); assert.deepEqual(f.src, ["deficit"]);
});
test("several lifts dropping together reads as tiredness", () => {
  const ws = [200, 205, 210, 212, 195, 190], T = run(ws.map((w, i) => sess((5 - i) * 3.5 + 0.5, { bench: [w, 8], row: [w - 40, 8], squat: [w + 40, 8] })));
  const fs = findings(T); assert.equal(fs[0].id, "all:down"); assert.equal(fs[0].fix.type, "easy"); assert.ok(!fs.some((x) => x.id.startsWith("g:")));
  assert.ok(!findings(T, { easyNow: true }).some((x) => x.id === "all:down"));
});
test("lifts with no muscles hold back low-volume advice", () => {
  const a = course("bench", flat); a.forEach((x) => x.efforts.push(...sess(0, { mystery: [50, 10] }).efforts));
  const fs = findings(run(a)); assert.equal(fs.find((x) => x.id === "g:chest").fix.type, "lookup"); assert.equal(fs.find((x) => x.id === "uncounted").fix.lift, "mystery");
});
test("what Coach is sent holds no wearable numbers", () => {
  const d = JSON.stringify(digest(run(course("bench", flat)))); assert.ok(!/sleep|steps|resting|readiness|hrv|oura/i.test(d)); assert.ok(d.includes('"Chest"'));
});
