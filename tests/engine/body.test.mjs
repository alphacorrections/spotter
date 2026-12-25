// The body model's rules: which muscles a lift counts for, and what each status means.
import test from "node:test";
import assert from "node:assert/strict";
import { credits, liftTrend, bodyStatus, systemStatus, recoveryState, nextStep, GROW_MIN } from "../../src/engine/body.mjs";

const EX = {
  bench: { name: "Barbell Bench Press - Medium Grip", muscles: ["chest"], secondary: ["shoulders", "triceps"] },
  incline: { name: "Incline Dumbbell Press", muscles: ["chest"], secondary: ["shoulders", "triceps"] },
  declinePush: { name: "Decline Push-Up", muscles: ["chest"], secondary: ["shoulders", "triceps"] },
  lateral: { name: "Side Lateral Raise", muscles: ["shoulders"], secondary: [] },
  facepull: { name: "Face Pull", muscles: ["shoulders"], secondary: ["middle back"] },
  ohp: { name: "Standing Military Press", muscles: ["shoulders"], secondary: ["triceps"] },
  row: { name: "Seated Cable Rows", muscles: ["middle back"], secondary: ["biceps", "lats", "shoulders"] },
  shrug: { name: "Barbell Shrug", muscles: ["traps"], secondary: [] },
  squat: { name: "Barbell Squat", muscles: ["quadriceps"], secondary: ["calves", "glutes", "hamstrings", "lower back"] },
  twist: { name: "Russian Twist", muscles: ["abdominals"], secondary: [] },
  crunch: { name: "Crunches", muscles: ["abdominals"], secondary: [] },
  custom: { name: "Kev's curl", primary_muscles: ["biceps"], secondary_muscles: ["forearms"] },
};
const exerciseOf = (id) => EX[id];
const NOW = new Date("2026-12-25T18:00:00").getTime(), DAY = 86400000;
const session = (daysAgo, sets, extra = {}) => ({
  domain: "strength", started_at: new Date(NOW - daysAgo * DAY).toISOString(),
  efforts: sets.flatMap(([id, n, weight, reps]) => Array.from({ length: n }, (_, i) => ({ exercise_id: id, kind: "work", weight, reps, seq: i }))), ...extra,
});

test("a set counts in full for the muscle a lift is built around and half for the helpers", () => {
  assert.deepEqual(credits(EX.bench), { chest: 1, chest_upper: 0.5, delt_front: 0.5, triceps: 0.5 });
  assert.deepEqual(credits(EX.squat), { quads: 1, calves: 0.5, glutes: 0.5, hams: 0.5, erectors: 0.5 });
  assert.deepEqual(credits(EX.custom), { biceps: 1, forearms: 0.5 });
});
test("incline work is aimed at the upper chest, and feet-up push-ups count the same way", () => {
  assert.equal(credits(EX.incline).chest_upper, 1); assert.equal(credits(EX.incline).chest, 0.5);
  assert.equal(credits(EX.declinePush).chest_upper, 1);
});
test("shoulder lifts are split into front, side and rear by what they are", () => {
  assert.equal(credits(EX.lateral).delt_side, 1); assert.equal(credits(EX.lateral).delt_rear, undefined);
  assert.equal(credits(EX.facepull).delt_rear, 1);
  assert.equal(credits(EX.ohp).delt_front, 1); assert.equal(credits(EX.ohp).delt_side, 0.5);
  assert.equal(credits(EX.row).delt_rear, 0.5, "a row's shoulder work is the rear delt");
  assert.equal(credits(EX.bench).delt_front, 0.5, "a press's shoulder work is the front delt");
});
test("rows are mid back, shrugs are upper traps, twists are obliques", () => {
  assert.equal(credits(EX.row).traps_mid, 1); assert.equal(credits(EX.shrug).traps_upper, 1);
  assert.equal(credits(EX.twist).obliques, 1); assert.equal(credits(EX.crunch).abs, 1); assert.equal(credits(EX.crunch).obliques, 0.5);
});
test("a lift's trend: new, up, stalled, down", () => {
  assert.equal(liftTrend([100, 105]), "new");
  assert.equal(liftTrend([100, 102, 105]), "up");
  assert.equal(liftTrend([100, 105, 105, 104, 105]), "stalled");
  assert.equal(liftTrend([100, 110, 100, 101]), "down");
  assert.equal(liftTrend([100, 101, 103, 106]), "up");
});

const climbing = () => [26, 23, 19, 16, 12, 9, 5, 2].map((d, i) => session(d, [["bench", 6, 135 + i * 5, 8]]));
test("enough sets and rising lifts reads as growing", () => {
  const r = bodyStatus({ activities: climbing(), exerciseOf, now: NOW });
  assert.equal(r.units.chest.status, "growing");
  assert.equal(r.units.chest.typical, 12);
  assert.equal(r.units.triceps.status, "steady", "6 indirect sets a week holds, with no lift of its own to judge");
  assert.equal(r.units.quads.status, "none");
  assert.equal(r.order[0], "chest", "nothing needs attention, so the biggest worker leads");
});
test("the same numbers for three sessions reads as stalled", () => {
  const acts = [26, 23, 19, 16, 12, 9, 5, 2].map((d) => session(d, [["bench", 6, 185, 8]]));
  const r = bodyStatus({ activities: acts, exerciseOf, now: NOW });
  assert.equal(r.units.chest.status, "stalled");
  assert.match(nextStep(r.units.chest, r.recovery), /Change one thing/);
});
test("a couple of sets a week reads as under-dosed, and says how many to add", () => {
  const acts = [22, 15, 8, 1].map((d, i) => session(d, [["lateral", 2, 15 + i, 12]]));
  const r = bodyStatus({ activities: acts, exerciseOf, now: NOW });
  assert.equal(r.units.delt_side.status, "low");
  assert.equal(r.units.delt_side.typical, 2);
  assert.match(nextStep(r.units.delt_side), new RegExp(`Add ${GROW_MIN - 2} or more`));
});
test("nothing for 18 days reads as fading", () => {
  const acts = [40, 36, 33, 29, 26, 20].map((d, i) => session(d, [["squat", 5, 200 + i * 10, 5]]));
  const r = bodyStatus({ activities: acts, exerciseOf, now: NOW });
  assert.equal(r.units.quads.status, "fading");
  assert.equal(r.units.quads.daysSince, 20);
});
test("a big jump in sets on short sleep reads as overreaching", () => {
  const base = [26, 22, 19, 15, 12, 8].map((d, i) => session(d, [["squat", 4, 200 + i * 5, 5]]));
  const spike = [5, 3, 1].map((d, i) => session(d, [["squat", 8, 225, 5]]));
  const health = [1, 2, 3, 4, 5].map((d) => ({ day: new Date(NOW - d * DAY).toISOString().slice(0, 10), sleep_minutes: 320 }));
  const r = bodyStatus({ activities: base.concat(spike), exerciseOf, health, now: NOW });
  assert.equal(r.units.quads.status, "over");
  assert.ok(r.recovery.poor);
  const calm = bodyStatus({ activities: base.concat(spike), exerciseOf, now: NOW });
  assert.notEqual(calm.units.quads.status, "over", "the same jump with nothing else wrong is not called overreaching");
});
test("an easy week does not make a muscle look under-dosed", () => {
  const acts = [26, 23, 19, 16, 12, 9].map((d, i) => session(d, [["bench", 6, 135 + i * 5, 8]])).concat([session(3, [["bench", 2, 95, 8]])]);
  const easy = [{ from: new Date(NOW - 6 * DAY).toISOString().slice(0, 10), to: new Date(NOW).toISOString().slice(0, 10) }];
  const r = bodyStatus({ activities: acts, exerciseOf, easy, now: NOW });
  assert.ok(r.deload);
  assert.equal(r.units.chest.typical, 12);
  assert.notEqual(r.units.chest.status, "low");
});
test("a muscle is rebuilding for a day and a half after it was trained, longer when sleep is short", () => {
  const acts = climbing().concat([session(1.25, [["squat", 5, 225, 5]]), session(0.4, [["lateral", 4, 20, 12]])]);
  const r = bodyStatus({ activities: acts, exerciseOf, now: NOW });
  assert.equal(r.units.delt_side.fresh, "rebuilding");
  assert.equal(r.units.quads.fresh, "rebuilding");
  assert.equal(r.units.chest.fresh, "ready");
  const later = bodyStatus({ activities: acts, exerciseOf, now: NOW + 0.5 * DAY });
  assert.equal(later.units.quads.fresh, "ready", "42 hours on");
  const health = [1, 2, 3].map((d) => ({ day: new Date(NOW + 0.5 * DAY - d * DAY).toISOString().slice(0, 10), sleep_minutes: 300 }));
  assert.equal(bodyStatus({ activities: acts, exerciseOf, health, now: NOW + 0.5 * DAY }).units.quads.fresh, "rebuilding", "short sleep stretches it to 48 hours");
});
test("the first sessions read as starting, not as a verdict", () => {
  const r = bodyStatus({ activities: [session(1, [["bench", 4, 135, 8]])], exerciseOf, now: NOW });
  assert.equal(r.units.chest.status, "starting");
});
test("the systems read the week: cardio minutes, steps, sleep, lifting days, heat", () => {
  const acts = [
    { domain: "cardio", started_at: new Date(NOW - 1 * DAY).toISOString(), duration_s: 40 * 60, efforts: [{ kind: "steady", hr_zone: 2 }] },
    { domain: "cardio", started_at: new Date(NOW - 3 * DAY).toISOString(), duration_s: 25 * 60, efforts: [{ kind: "interval", hr_zone: 4 }] },
    { domain: "recovery", started_at: new Date(NOW - 2 * DAY).toISOString(), duration_s: 20 * 60, title: "Sauna", efforts: [{ kind: "hold", extra: { type: "Sauna" } }] },
    { domain: "recovery", started_at: new Date(NOW - 2 * DAY).toISOString(), duration_s: 3 * 60, title: "Cold plunge", efforts: [{ kind: "hold", extra: { type: "Cold plunge" } }] },
  ].concat(climbing());
  const health = [0, 1, 2, 3].map((d) => ({ day: new Date(NOW - d * DAY).toISOString().slice(0, 10), sleep_minutes: 440, steps: 9000 + d * 100 }));
  const s = systemStatus({ activities: acts, health, now: NOW, age: 34 });
  assert.equal(s.cardio.easy, 40); assert.equal(s.cardio.hard, 25); assert.equal(s.cardio.points, 90); assert.equal(s.cardio.level, "some");
  assert.equal(s.steps.avg, 9150); assert.equal(s.steps.level, "good");
  assert.equal(s.sleep.level, "good");
  assert.equal(s.lifting.perWeek, 2); assert.equal(s.lifting.level, "good");
  assert.equal(s.heat.sessions, 1); assert.equal(s.heat.cold, 1);
  assert.equal(systemStatus({ now: NOW }).cardio.level, "none");
});
test("one logged night or day of steps is shown, but one short night is not enough to flag recovery", () => {
  const day = (d) => new Date(NOW - d * DAY).toISOString().slice(0, 10);
  const s = systemStatus({ activities: [], health: [{ day: day(0), sleep_minutes: 300, steps: 5000 }], now: NOW });
  assert.equal(s.sleep.minutes, 300); assert.equal(s.sleep.nights, 1); assert.equal(s.sleep.level, "low");
  assert.equal(s.steps.avg, 5000); assert.equal(s.steps.days, 1);
  assert.equal(s.recovery.poor, false); assert.equal(s.recovery.sleep, null);
  const none = systemStatus({ activities: [], health: [], now: NOW });
  assert.equal(none.sleep.minutes, null); assert.equal(none.sleep.level, "none"); assert.equal(none.steps.avg, null);
});
test("recovery is called short on little sleep, low readiness or rough sessions", () => {
  const day = (d) => new Date(NOW - d * DAY).toISOString().slice(0, 10);
  assert.equal(recoveryState({ health: [1, 2, 3].map((d) => ({ day: day(d), sleep_minutes: 450 })), now: NOW }).poor, false);
  assert.equal(recoveryState({ health: [1, 2, 3].map((d) => ({ day: day(d), sleep_minutes: 330 })), now: NOW }).poor, true);
  assert.equal(recoveryState({ health: [{ day: day(0), readiness: 58 }], now: NOW }).poor, true);
});
