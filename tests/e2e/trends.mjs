// The Trends screen: graphs, what stands out, turning a suggestion into a plan edit, and what Coach is sent.
import { chromium, serveApp, phone, act, see, onboard, state, setState, check, ok, count, fs, APP } from "./lib.mjs";
const browser = await chromium.launch(), app = await serveApp();
let bad = 0; const ck = (c, l, d) => { try { check(c, l, d); } catch (e) { bad++; console.log(e.message); } };
const pic = async (p, n) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await p.waitForTimeout(250); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); } };
try {
  const p = await phone(browser, "trends"); await onboard(p, "Kevin", { plan: "block-2-hypertrophy-strength-lean" }); await p.waitForTimeout(200);
  ck((await p.evaluate(() => { location.hash = "#progress"; }), await p.waitForTimeout(300), await p.locator(".trmini").count()) === 0, "a new account sees no Trends card yet");
  await p.goto(APP + "#trends"); await see(p, "Two lifting sessions start a line here"); ok("and an empty Trends screen says what it needs");
  // Ten weeks: bench flat, rows climbing, raises moved to another machine half way, cardio stopped, one own lift with no muscles.
  await setState(p, (s) => {
    const slots = s.blocks[0].plan.sessions.flatMap((x) => x.slots), DAY = 864e5, now = Date.now(); s.activities = [];
    const e = (id, w, r, n, t) => Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), exercise_id: id, set_number: i + 1, kind: "work", weight: w, weight_unit: "lb", reps: r, logged_at: new Date(t + i * 150000).toISOString() }));
    for (let i = 0; i < 20; i++) { const t = now - (19 - i) * 3.5 * DAY - 36e5; s.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "Upper", started_at: new Date(t).toISOString(), ended_at: new Date(t + 36e5).toISOString(), duration_s: 3600, efforts: [...e("Barbell_Bench_Press_-_Medium_Grip", [185, 190, 185][i % 3], 8, 3, t), ...e("Bent_Over_Barbell_Row", 120 + i * 3, 8, 3, t + 6e5), ...e("Side_Lateral_Raise", i < 10 ? 60 + i : 25 + i / 2, 12, 3, t + 12e5)] }); }
    for (const d of [40, 47, 54]) s.activities.push({ id: crypto.randomUUID(), domain: "cardio", title: "Run", started_at: new Date(now - d * DAY).toISOString(), ended_at: new Date(now - d * DAY).toISOString(), duration_s: 1800, efforts: [] });
    for (let n = 0; n < 35; n++) s.health.push({ day: new Date(now - n * DAY).toISOString().slice(0, 10), source: "oura", sleep_minutes: 460, steps: 8000, resting_hr: 55, readiness: 80, pushed: 1 });
    s.me.settings.first_slot = slots[0].exercise;
  });
  // The plan's own chest press stands in for the bench, so a suggestion has something to edit.
  await setState(p, (s) => { const sl = s.blocks[0].plan.sessions.flatMap((x) => x.slots); for (const x of sl) if (/Bench_Press/.test(x.exercise) && !/Incline|Dumbbell/.test(x.exercise)) x.exercise = "Barbell_Bench_Press_-_Medium_Grip"; });
  await p.goto(APP + "#progress"); await see(p, "Trends"); await p.waitForTimeout(200);
  ck(/Strength .+ in \d+ weeks/.test(await p.locator(".trmini").innerText()) && (await p.locator(".trmini path.tr-line").count()) === 1, "Progress shows a Trends card with the overall line", await p.locator(".trmini").innerText());
  await act(p, "goTrends"); await see(p, "What stands out");
  ck((await p.evaluate(() => document.querySelector(".nav .on")?.dataset.nav)) === "progress" && (await p.locator("#trchart .tr-line").count()) === 1, "it opens the graph, with the Progress tab still lit");
  ck((await p.locator("#trchart").innerText()).length > 0 && !/NaN|undefined|Infinity/.test(await p.locator("#app").innerHTML()), "no broken numbers anywhere on the page");
  const stands = await p.locator("#app").innerText();
  ck(/Chest has levelled off/.test(stands) && /Cardio has dropped off/.test(stands) && /Back is your fastest mover/.test(stands), "it finds the flat chest, the missing cardio and the climbing back", stands.slice(0, 900));
  ck(!/Shoulders (are slipping|have levelled)/.test(stands), "changing machines on raises is not read as getting weaker");
  await pic(p, "stands");

  // Compare, one lift, scrub
  await act(p, "trPick"); await act(p, "trTog", '[data-k="chest"]'); await act(p, "trTog", '[data-k="back"]'); await act(p, "trTog", '[data-k="triceps"]').catch(() => {});
  await act(p, "trTog", '[data-k="triceps"]').catch(() => {}); await act(p, "trTog", '[data-k="all"]');
  ck((await p.locator("#trchart .tr-line").count()) === 2 && (await p.locator("#trchart .tr-line.c2").count()) === 1, "taking one off leaves the others in their own colours");
  // Everything at once
  await act(p, "trAll", '[data-g="muscles"]'); const nMus = (await p.locator("#trlist .chip[aria-pressed]").evaluateAll((e) => e.filter((x) => !x.dataset.k.startsWith("x:") && x.dataset.k !== "all").length));
  ck(nMus >= 3 && (await p.locator("#trchart .tr-line").count()) === nMus, "Show all puts every muscle on the graph", String(nMus));
  await act(p, "trAll", '[data-g="lifts"]'); const n = await p.locator("#trchart .tr-line").count(), names = await p.locator("#trchart .tr-end").count();
  ck(n > nMus && names === n, "and lifts can join them, each named at the end of its line", `${n} lines, ${names} names`);
  const ys = (await p.locator("#trchart .tr-end").evaluateAll((e) => e.map((x) => +x.getAttribute("y")))).sort((a, b) => a - b); ck(ys.every((y, i) => !i || y - ys[i - 1] > 12), "no two names overlap", ys.join());
  await p.locator("#sheet [data-close]").first().click(); await pic(p, "all"); await act(p, "trFocus", '[data-k="back"]');
  ck((await p.locator("#trchart .tr-line.on").count()) === 1 && (await p.locator("#trchart .tr-line.off").count()) === n - 1, "tapping a name brings its line forward and fades the rest"); await pic(p, "focus");
  await act(p, "trFocus", '[data-k="back"]'); ck((await p.locator("#trchart .off").count()) === 0, "tapping it again brings them all back");
  await p.reload(); await see(p, "What stands out"); ck((await p.locator("#trchart .tr-line").count()) === n, "your picks are still there after a restart");
  await act(p, "trOne"); ck((await p.locator("#trchart .tr-line").count()) === 1, "Clear goes back to one line");
  await act(p, "trPick"); await act(p, "trTog", '[data-k="chest"]'); await act(p, "trTog", '[data-k="back"]'); await act(p, "trTog", '[data-k="all"]');
  await p.fill("#trq", "lateral"); ck((await p.locator("#trlist .chip").count()) === 1, "the search finds a lift"); await p.locator("#sheet [data-close]").first().click();
  const box = await p.locator("#trchart").boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + 50); await p.waitForTimeout(100);
  ck(/Around /.test(await p.locator("#trread").innerText()) && (await p.locator("#trhair line").count()) === 1, "a finger or mouse on the graph reads out that week");
  await p.evaluate(() => scrollTo(0, 0)); await act(p, "trPick"); await act(p, "trTog", '[data-k="x:Side_Lateral_Raise"]'); await act(p, "trTog", '[data-k="chest"]'); await act(p, "trTog", '[data-k="back"]'); await p.locator("#sheet [data-close]").first().click();
  const d = await p.locator("#trchart .tr-line").getAttribute("d");
  ck((d.match(/M/g) || []).length === 2 && /different machine/.test(await p.locator(".trcard").innerText()), "one lift shows its real weights, with a gap where the machine changed");
  ck(/lb/.test(await p.locator("#trread").innerText()), "in pounds, not percent"); await pic(p, "lift");
  for (const m of ["endurance", "sets", "body"]) { await act(p, "trMetric", `[data-v="${m}"]`); await p.waitForTimeout(80); ck((await p.locator("#trchart svg").count()) === 1 && !/NaN/.test(await p.locator(".trcard").innerHTML()), `${m} draws`); }
  for (const v of ["4", "26", "0", "13"]) { await act(p, "trRange", `[data-v="${v}"]`); ck(!/NaN/.test(await p.locator(".trcard").innerHTML()), `range ${v} draws`); }
  await act(p, "trMetric", '[data-v="strength"]');

  // A suggestion becomes a plan edit, once you say so
  const slotsOf = (s) => s.blocks[0].plan.sessions.flatMap((x) => x.slots).filter((x) => x.exercise === "Barbell_Bench_Press_-_Medium_Grip").map((x) => x.sets ?? null).join();
  const s0 = slotsOf(await state(p)); await act(p, "trFix", '[data-id="g:chest"]'); await see(p, "Make this change?"); await pic(p, "fix");
  ck(slotsOf(await state(p)) === s0, "looking at a change does not make it"); await act(p, "trApply"); await see(p, "Changes you're trying");
  const st = await state(p); ck(slotsOf(st) !== s0 && st.me.settings.trend_log["g:chest"].did.length > 5, "making it edits the plan and remembers when", `${s0} -> ${slotsOf(st)}`);
  ck((await p.locator('[data-f="g:chest"]').count()) === 0 && /Too soon to judge/.test(await p.locator("#app").innerText()), "the card steps aside for three weeks"); await pic(p, "trying");
  await setState(p, (s) => { s.me.settings.trend_log["g:chest"].at = new Date(Date.now() - 24 * 864e5).toISOString().slice(0, 10); }); await see(p, "What stands out");
  ck(/since then\./.test(await p.locator(".trtry").innerText()) && (await p.locator('[data-f="g:chest"]').count()) === 1, "after three weeks it says how it went, and speaks up again if the muscle is still flat", await p.locator(".trtry").innerText());
  await act(p, "trHide", '[data-id="cardio"]'); ck((await p.locator('[data-f="cardio"]').count()) === 0, "Hide puts a card away for two weeks");
  await act(p, "trHow"); await see(p, "Where the numbers come from"); ck((await p.locator("#sheet .bsrc a").count()) === 12, "the info sheet lists its twelve studies"); await pic(p, "how"); await p.locator("#sheet [data-close]").first().click();
  ck(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing runs off the side");
  ck(!p.errors.length, "no page errors", p.errors.join(" | "));
} catch (e) { bad++; console.log("NOT OK - " + e.message); } finally { await browser.close(); app.close(); }
console.log(`passed: ${count()}  failed: ${bad}`); process.exit(bad ? 1 : 0);
