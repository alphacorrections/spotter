// The full browser suite. Real app build, real Postgres with Spotter's migrations,
// PostgREST in front of it, several "phones" at once. Prints one line per check.
import { execFileSync } from "node:child_process";
import { chromium, serveApp, phone, act, tap, see, state, setState, shot, onboard, signIn, logAll, check, ok, count, sql, fs, path, ROOT, APP } from "./lib.mjs";

const PGRST = process.env.POSTGREST || "/home/claude/vendor-data/postgrest/postgrest";
const SHOTS = process.env.SHOTS || "";
const work = execFileSync("bash", [path.join(ROOT, "tests/e2e/stack.sh"), "start", PGRST], { encoding: "utf8" }).trim().split("\n").pop();
const app = await serveApp();
const browser = await chromium.launch();
const pages = [];
const snap = async (page, name, w = 390) => { if (SHOTS) await shot(page, `${name}-${w}`, SHOTS); };
let failed = null;

try {
  // ============================================================ one phone, no account
  const k = await phone(browser, "kevin"); pages.push(k);
  const rec = await onboard(k, "Kevin", { focus: "hypertrophy", days: 5, plan: "block-2-hypertrophy-strength-lean" });
  await see(k, "Up next");
  { // Each lift in today's list has an info button
    const nRows = await k.locator(".pickrow").count(), nInfo = await k.locator('.pickrow [data-act="howId"]').count();
    await k.locator('.pickrow [data-act="howId"]').first().click(); await see(k, "Equipment");
    check(nRows >= 5 && nInfo === nRows, "every lift on Today has an info button that explains it", nRows + " rows, " + nInfo + " buttons");
    await snap(k, "today-info"); await tap(k, "#sheet [data-close]");
  }
  let s = await state(k);
  check(rec === "ppl-upper-lower-5" && s.blocks.length === 1 && s.blocks[0].program_slug === "block-2-hypertrophy-strength-lean", "setup recommends the 5-day Push/Pull/Legs + Upper/Lower plan, and starts the plan picked", rec);
  check((await k.locator(".hero .heroT").innerText()) === "Legs A", "Today shows the first session of the plan");
  await snap(k, "today");

  await act(k, "start");
  await see(k, "Walking Lunge DB");
  check((await k.locator("#lift0 input[data-f=weight]").inputValue()) === "", "a first-time lift asks you to find your weight, no guess");
  check((await k.locator("#lift0 input[data-f=reps]").inputValue()) === "6", "and starts the reps at the bottom of the range");
  check(await k.getByText("Weight is both dumbbells added together").first().isVisible(), "dumbbell lifts say the weight is both dumbbells added");
  await snap(k, "log");

  // Why and how
  await act(k, "why", '[data-i="0"]'); await see(k, "No history for this lift yet"); ok("Why this target explains a first-time lift");
  await tap(k, "#sheet [data-close]");
  await act(k, "how", '[data-i="1"]'); await see(k, "Works"); ok("How-to sheet opens with the muscles worked");
  await tap(k, "#sheet [data-close]");

  // Swap the hip thrust for pain
  await act(k, "swapOpen", '[data-i="1"]');
  await see(k, "Barbell Glute Bridge"); await snap(k, "swap");
  await act(k, "swapPick", '[data-id="Barbell_Glute_Bridge"]');
  await act(k, "swapReason", '[data-v="pain"]');
  check(await k.locator("#swapToday").isHidden(), "a swap for pain cannot be today-only");
  await act(k, "swapDo", '[data-scope="block"]');
  s = await state(k);
  check(s.me.no_go.some((n) => n.exercise_id === "Barbell_Hip_Thrust"), "the lift that hurt goes on the no-go list");
  check(s.blocks[0].plan.sessions[0].slots[1].exercise === "Barbell_Glute_Bridge", "and is replaced for the rest of the block");
  check(s.changes[0].reason === "pain" && s.changes[0].scope === "block", "the reason for the swap is recorded");

  // Warm-up matched to the session
  await tap(k, '[data-act="warmOpen"]'); await see(k, "Moving, not holding");
  const warmTxt = await k.locator("#sheet").innerText();
  check(/squat|Leg swings|hip/i.test(warmTxt) && !/Arm circles|Wall slides/.test(warmTxt) && /ramp up on/i.test(warmTxt), "a leg day suggests a leg warm-up and ramp-up sets", warmTxt.slice(0, 160));
  await tap(k, '#sheet [data-act="warmDone"]');
  check((await state(k)).activities[0].warm === 1, "the warm-up can be ticked off");
  // Body weight on a weighted lift: − at zero reads BW, and it logs as body weight
  await k.locator('#lift3 input[data-f="weight"]').fill("5"); await k.locator('#lift3 input[data-f="weight"]').blur();
  await tap(k, '#lift3 [data-act="stp"][data-f="weight"][data-d="-1"]'); await tap(k, '#lift3 [data-act="stp"][data-f="weight"][data-d="-1"]');
  check((await k.locator('#lift3 input[data-f="weight"]').inputValue()) === "BW", "stepping the weight down to zero shows BW for body weight", await k.locator('#lift3 input[data-f="weight"]').inputValue());
  await tap(k, '#lift3 [data-act="stp"][data-f="weight"][data-d="1"]');
  check(+(await k.locator('#lift3 input[data-f="weight"]').inputValue()) > 0, "and + goes back to a weight");
  // Hold + to move fast
  await k.locator('#lift3 input[data-f="weight"]').fill("100"); await k.locator('#lift3 input[data-f="weight"]').blur();
  const plus = await k.locator('#lift3 [data-act="stp"][data-f="weight"][data-d="1"]').boundingBox();
  await k.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2); await k.mouse.down(); await k.waitForTimeout(1000); await k.mouse.up();
  const held = +(await k.locator('#lift3 input[data-f="weight"]').inputValue());
  check(held >= 115, "holding + keeps adding weight", String(held));
  await tap(k, '#lift3 [data-act="stp"][data-f="weight"][data-d="1"]');
  const tapped = +(await k.locator('#lift3 input[data-f="weight"]').inputValue());
  check(tapped > held && tapped - held <= 10, "and a single tap after that is still one step", held + " to " + tapped);
  await k.locator('#lift3 input[data-f="weight"]').fill(""); await k.locator('#lift3 input[data-f="weight"]').blur();
  // Skip a set with a reason, undo it, then skip the rest of a lift
  await tap(k, '[data-act="skipAsk"][data-i="7"]'); await tap(k, '#sheet [data-act="skipWhy"][data-v="Out of time"]'); await k.fill("#skipnote", "gym closing"); await tap(k, '#sheet [data-act="skipDo"]:not([data-all])');
  let sk = (await state(k)).activities[0].efforts.filter((e) => e.kind === "skip");
  check(sk.length === 1 && sk[0].set_number === 1 && sk[0].note === "Out of time: gym closing" && sk[0].reps === null && (await k.locator("#lift7 .setrow.skipped").count()) === 1 && (await k.locator('#lift7 [data-act="logSet"][data-n="2"]').count()) === 1, "a set can be skipped with a reason, and the next set moves up", JSON.stringify(sk[0] && sk[0].note));
  await tap(k, '#lift7 .setrow.skipped [data-act="unlog"]');
  check((await state(k)).activities[0].efforts.filter((e) => e.kind === "skip").length === 0 && (await k.locator('#lift7 [data-act="logSet"][data-n="1"]').count()) === 1, "a skip can be undone");
  // Log the whole session
  await logAll(k, (i, n, cur) => (cur ? null : [70, 185, 70, 90, 50, 80, 45][i]), () => 10);
  s = await state(k);
  let a = s.activities[0];
  check(a.efforts.filter((e) => e.kind === "work").length === 27, "every set of the session logs (27 sets across 8 lifts)", String(a.efforts.length));
  // Finished lifts fold to one line and can be opened again
  const foldedN = await k.locator(".lift.folded").count();
  check(foldedN >= 5 && (await k.locator("#lift0.folded .setrow").count()) === 0, "a finished lift folds down to one line", String(foldedN));
  await tap(k, '#lift0 [data-act="liftFold"]');
  check((await k.locator("#lift0 .setrow.done").count()) >= 3 && (await k.locator('#lift0 [data-act="unlog"]').count()) >= 3, "a folded lift opens again so its sets can be changed");
  await tap(k, '#lift0 .liftfoot [data-act="liftFold"][data-shut]');
  check((await k.locator("#lift0.folded").count()) === 1, "and folds back");
  { // Sauna, cardio and stretching can be added without leaving the session
    await act(k, "afterMenu"); await tap(k, '#sheet [data-act="logHeat"]'); await k.locator('#sheet [data-act="heatSave"]').waitFor();
    await k.locator("#sheet input").first().fill("15"); await tap(k, '#sheet [data-act="heatSave"]'); await k.waitForTimeout(200);
    const st0 = await state(k);
    check(st0.activities.some((x) => x.domain === "recovery" && x.ended_at) && st0.activities.some((x) => x.open) && /#log/.test(k.url()), "a sauna can be logged from inside a lifting session, and the session stays open");
    await setState(k, (s2) => { s2.activities = s2.activities.filter((x) => x.domain !== "recovery"); });
    await k.goto(APP + "#log"); await k.locator(".lift").first().waitFor();
  }
  await snap(k, "log-folded");
  { // A finished lift can be opened and folded back from its header
    const f0 = await k.locator(".lift.folded").count();
    await k.locator(".lift.folded .foldbtn").first().click(); await k.locator('.lifthead [data-act="liftFold"][data-shut="1"]').first().waitFor();
    await snap(k, "log-reopened");
    await k.locator('.lifthead .ibtn[data-act="liftFold"][data-shut="1"]').first().click(); await k.waitForTimeout(150);
    check(f0 >= 1 && (await k.locator(".lift.folded").count()) === f0 && (await k.locator(".lift.folded .tp-tile.done svg").count()) >= 1, "a finished lift you opened folds back from its header", String(f0));
  }
  check(a.efforts.every((e) => e.verdict === "first"), "first-time sets are marked First time, not judged");
  check(a.efforts.find((e) => e.exercise_id === "Sissy_Squat").weight === null, "bodyweight finisher logs reps with no weight");
  await act(k, "finishAsk"); await act(k, "rate", '[data-v="4"]'); await k.fill("#fnote", "Good start");
  await snap(k, "finish");
  await act(k, "finishDo"); await see(k, "Legs A logged");
  { // A picture of the workout to share
    check((await k.locator('#sheet [data-act="shareOpen"]').count()) === 1, "the finish sheet offers a picture to share");
    await tap(k, '#sheet [data-act="shareOpen"]'); await k.locator("#shareimg").waitFor();
    const im = await k.evaluate(async () => { const i = document.getElementById("shareimg"); await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight, alt: i.alt, src: i.src }; });
    check(im.w === 1080 && im.h === 1920 && /Legs A: \d+ sets/.test(im.alt) && !/sleep score|readiness/i.test(await k.locator("#sheet").innerText().then((x) => x.replace(/no sleep, body or wearable numbers/, ""))), "the picture is a tall 1080 by 1920 card of this workout, with no health data", im.w + "x" + im.h + " " + im.alt);
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "share-card.jpg"), Buffer.from(im.src.split(",")[1], "base64"));
    check((await k.locator('#sheet [data-act="shareSave"]').count()) === 1, "and it can be saved");
    await tap(k, '#sheet [data-act="shareShape"][data-v="post"]');
    const ip = await k.evaluate(async () => { const i = document.getElementById("shareimg"); await i.decode(); return { h: i.naturalHeight, src: i.src }; });
    check(ip.h === 1350, "the shape can be switched to a 4:5 post");
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "share-card-post.jpg"), Buffer.from(ip.src.split(",")[1], "base64"));
    await tap(k, '#sheet [data-act="shareShape"][data-v="story"]');
    im.src = await k.evaluate(async () => { const i = document.getElementById("shareimg"); await i.decode(); return i.src; });
    await k.fill("#sharenote", "First day back after the easy week. Legs felt strong and the bicep held up fine the whole way through.");
    await k.waitForFunction((old) => document.getElementById("shareimg").src !== old, im.src);
    const im1 = await k.evaluate(async () => { const i = document.getElementById("shareimg"); await i.decode(); return i.src; });
    check((await k.evaluate(() => document.activeElement.id)) === "sharenote", "typing a note redraws the picture and keeps the keyboard up");
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "share-card-note.jpg"), Buffer.from(im1.split(",")[1], "base64"));
    im.src = im1;
    // Add a photo: it becomes the background, with the stats laid over it
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
    await k.setInputFiles("#sharefile", [{ name: "gym.png", mimeType: "image/png", buffer: png }]);
    await k.locator('#sheet [data-act="sharePhotoDrop"]').waitFor();
    const im2 = await k.evaluate(async () => { const i = document.getElementById("shareimg"); await i.decode(); return { w: i.naturalWidth, src: i.src }; });
    check(im2.w === 1080 && im2.src !== im.src, "a photo you take or pick is worked into the picture");
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "share-card-photo.jpg"), Buffer.from(im2.src.split(",")[1], "base64"));
    await tap(k, '#sheet [data-act="sharePhotoDrop"]');
    check((await k.locator('#sheet [data-act="sharePhotoDrop"]').count()) === 0, "and can be taken off again");
    await k.evaluate(() => { const b = document.createElement("button"); b.setAttribute("data-act", "coolOpen"); document.body.appendChild(b); b.click(); b.remove(); });
  }
  await see(k, "Slow holds");
  const coolTxt = await k.locator("#sheet").innerText();
  check(/Couch stretch|hamstring stretch|Figure four/i.test(coolTxt) && !/Doorway chest/.test(coolTxt), "finishing a leg day offers leg stretches to cool down", coolTxt.slice(0, 160));
  if (process.env.SHOTS) await k.screenshot({ path: process.env.SHOTS + "/cooldown.png" });
  await tap(k, "#sheet [data-close]");
  check((await state(k)).activities[0].warm === undefined, "the warm-up tick is not kept on the finished session");
  await see(k, "Done for today");
  s = await state(k);
  check(s.blocks[0].position === 1 && s.activities[0].checkin.rating === 4, "finishing moves the block on and saves the private rating");

  // A week later, same session: targets come from what was lifted
  await setState(k, (st) => {
    const back = (iso) => new Date(new Date(iso).getTime() - 7 * 86400000).toISOString();
    for (const x of st.activities) { x.started_at = back(x.started_at); x.ended_at = back(x.ended_at); x.efforts.forEach((e) => { e.logged_at = back(e.logged_at); }); }
    st.blocks[0].position = 7; st.blocks[0].last_done = null;
  });
  await see(k, "Up next");
  check((await k.locator(".top .who span").innerText()).startsWith("Week 2 of 8"), "position 7 of a 7-day rotation is week 2");
  await see(k, "start 70 × 11"); ok("Today previews next targets from last week's sets");
  await act(k, "start"); await see(k, "Walking Lunge DB");
  check((await k.locator("#lift0 input[data-f=weight]").inputValue()) === "70" && (await k.locator("#lift0 input[data-f=reps]").inputValue()) === "11", "lunge 70 × 10 inside 6–12: same weight, one more rep");
  check((await k.locator("#lift1 input[data-f=weight]").inputValue()) === "195" && (await k.locator("#lift1 input[data-f=reps]").inputValue()) === "8", "glute bridge 185 × 10 hit the top of 8–10: +10 lb, back to 8");
  await act(k, "why", '[data-i="1"]'); await see(k, "That is progressive overload"); ok("Why this target explains the weight jump in plain words");
  await tap(k, "#sheet [data-close]");
  await act(k, "logSet", '[data-i="0"]'); await see(k, "Beat it");
  await k.locator("#lift1 input[data-f=reps]").fill("6"); await k.locator("#lift1 input[data-f=reps]").blur();
  await act(k, "logSet", '[data-i="1"]'); await see(k, "Big jump");
  await k.locator("#lift2 input[data-f=weight]").fill("60"); await k.locator("#lift2 input[data-f=weight]").blur();
  await act(k, "logSet", '[data-i="2"]'); await see(k, "Down");
  ok("verdicts: more reps = Beat it, heavier but under the range = Big jump, lighter = Down");
  check(await k.locator("#restchip").isVisible(), "a rest timer starts after a logged set");
  await snap(k, "log-week2");
  // Stepper buttons and adding an exercise off plan
  await act(k, "stp", '[data-k="legs_a.calf"][data-f="weight"][data-d="1"]');
  check((await k.locator("#lift3 input[data-f=weight]").inputValue()) === "95", "the + button moves weight by one 5 lb step");
  await act(k, "addExercise"); await k.fill("#exq", "goblet"); await act(k, "addPick", '[data-id="Goblet_Squat"]');
  await see(k, "Goblet Squat"); ok("any of the 880 exercises can be added to a session");
  await act(k, "addExercise"); await k.fill("#exq", "zercher carry thing"); await act(k, "newExercise"); await act(k, "newExerciseSave");
  s = await state(k);
  check(s.exercises.length === 1 && s.exercises[0].id.startsWith("u_"), "a lift that is not in the library can be created on the spot");
  await logAll(k, (i, n, cur) => (cur ? null : 50), (i, n, cur) => (cur ? null : 8));
  await act(k, "finishAsk"); await act(k, "finishDo"); await tap(k, "#sheet [data-close]");

  // Other domains
  await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logCardio"]'); await k.fill("#cmin", "30"); await k.fill("#cdist", "3.1"); await act(k, "cardioZone", '[data-v="2"]'); await act(k, "cardioSave");
  await act(k, "logWalk"); await k.fill("#wsteps", "8200"); await act(k, "walkSave");
  await act(k, "logYoga"); await k.fill("#ymin", "45"); await k.fill("#ylink", "https://example.com/class/12"); await act(k, "yogaSave");
  await act(k, "goRoutines");
  check((await k.locator('[data-act="openRoutine"]').count()) >= 7 && (await k.getByText("Suggested today").count()) === 1, "mobility lists every routine with today's suggestion on top");
  await act(k, "openRoutine"); await see(k, "Controlled reps"); await snap(k, "mobility");
  await k.locator("#mb0").check(); await act(k, "mobDone");
  await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logBody"]'); await k.fill("#bw", "205"); await k.fill("#bsleep", "7.5"); await act(k, "bodySave");
  s = await state(k);
  const doms = s.activities.map((x) => x.domain).sort().join(",");
  check(doms === "cardio,mobility,strength,strength,walking,yoga", "cardio, steps, yoga and mobility all log as activities", doms);

  // Calisthenics and HIIT routines, and the saved-to-try list
  await see(k, "Try something different"); await snap(k, "today-try");
  await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="pickRoutine"][data-kind="move"]');
  check((await k.locator('#sheet [data-act="openRoutine"]').count()) === 6, "six calisthenics and HIIT routines to follow along with");
  await tap(k, '#sheet [data-act="openRoutine"][data-key="cal_push"]'); await see(k, "3 rounds"); await snap(k, "calisthenics");
  await act(k, "mobRounds", '[data-d="-1"]'); await act(k, "mobDone");
  await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="pickRoutine"][data-kind="move"]'); await tap(k, '#sheet [data-act="openRoutine"][data-key="hiit_ten"]'); await act(k, "mobDone");
  s = await state(k);
  const cal = s.activities.find((x) => x.title === "Push and Core"), hiit = s.activities.find((x) => x.title === "Ten-Minute HIIT");
  check(cal.domain === "strength" && cal.efforts.length === 10 && cal.efforts.filter((e) => e.exercise_id === "Pushups").every((e) => e.reps === 10), "a calisthenics circuit logs as strength work: 2 rounds of 5 moves");
  check(hiit.domain === "cardio" && hiit.efforts.length === 20 && hiit.efforts[0].hr_zone === 4 && hiit.duration_s === 600, "a HIIT routine logs as 10 minutes of hard cardio");
  await act(k, "savedAdd"); await k.fill("#svurl", "watch this https://www.instagram.com/reel/Cx123abc/?igsh=zz great"); await k.fill("#svtitle", "Cable shoulder circuit"); await act(k, "savedTag", '[data-v="Upper"]'); await act(k, "savedSave");
  await see(k, "1 saved workout to try"); await act(k, "goSaved"); await see(k, "Cable shoulder circuit"); await snap(k, "saved");
  s = await state(k);
  check(s.saved[0].url === "https://www.instagram.com/reel/Cx123abc/?igsh=zz" && s.saved[0].tag === "Upper", "a pasted reel link is saved clean, with a name and a tag");
  await act(k, "savedOpen");
  check((await k.locator('#sheet a[href^="https://www.instagram.com/reel/"]').getAttribute("target")) === "_blank", "opening it goes to the original link in a new tab");
  await act(k, "savedTried"); await see(k, "Tried");
  await act(k, "goToday");
  check(s.activities.find((x) => x.domain === "cardio").efforts[0].distance_m === 4989 && s.health[0].sleep_minutes === 450, "distance is stored in metres, sleep in minutes");
  await see(k, "8,200 steps"); await snap(k, "today-done");

  // Coach: eating target
  await act(k, "goCoach"); await act(k, "eatOpen");
  await k.locator('#eatphase [data-v="cut"]').click(); await k.fill("#eatm", "2900"); await act(k, "eatSave");
  await see(k, "2300"); await see(k, "205 g");
  // How to eat it: macros, per-meal numbers, a sample day, and tips for the phase
  await k.locator("#sheet").waitFor({ state: "detached" }).catch(() => {});
  await act(k, "goEat"); await see(k, "A day that hits it");
  const eatTxt = await k.locator("#app").innerText();
  check(/Carbs/i.test(eatTxt) && /Protein at each meal/i.test(eatTxt) && /Tips for a cut/i.test(eatTxt) && /Protein cheat sheet/i.test(eatTxt), "the eating page shows macros, per-meal numbers, tips for the phase and a cheat sheet");
  const day1 = await k.locator(".tp-row.static .tp-t b").allInnerTexts();
  await act(k, "eatDiet", '[data-v="vegan"]');
  const day2 = (await k.locator("#app").innerText());
  check(!/chicken|beef|turkey|salmon|shrimp|tuna|yogurt|whey|egg/i.test(day2.split(/A day that hits it/i)[1].split(/Tips for/i)[0]), "choosing vegan gives a day with no meat, dairy or eggs");
  await act(k, "eatAnother");
  const day3 = await k.locator(".tp-row.static .tp-t b").allInnerTexts();
  check(day1.length >= 4 && day3.join() !== day1.join() && (await state(k)).me.settings.eat.diet === "vegan", "show another gives a different day, and the diet choice is remembered");
  await act(k, "eatDiet", '[data-v="any"]'); await snap(k, "eat", 390);
  await k.goto(APP + "#coach");
  ok("eating target: 2,900 maintenance on a cut gives 2,300 calories and 205 g protein");
  await snap(k, "coach");
  await act(k, "gloss", '[data-i="0"]'); await see(k, "one more rep"); await tap(k, "#sheet [data-close]");
  s = await state(k);
  check(s.blocks[0].nutrition_phase === "cut", "the running block knows you are on a cut");

  // Progress
  await act(k, "goToday"); await tap(k, '[data-nav="progress"]'); await see(k, "Lifts"); await snap(k, "progress");
  await act(k, "liftOpen", '[data-id="Dumbbell_Walking_Lunge"]'); await see(k, "Estimated one-rep max"); await snap(k, "lift-chart"); await tap(k, "#sheet [data-close]");
  ok("Progress charts a lift across sessions");

  // ---- Body: the 3D model on the Progress page
  {
    const tabs = await k.locator(".nav [data-nav]").evaluateAll((els) => els.map((e) => e.dataset.nav).join(" "));
    check(tabs === "today progress friends plans add", "the tabs run Today, Progress, Friends, Plans, then the + button", tabs);
    const ready = (p) => p.waitForFunction(() => window.__body && window.__body.view && window.__body.state === "ready" && document.querySelector(".bcanvas") && document.querySelector(".bcanvas").width > 10, null, { timeout: 30000 });
    const sel = () => k.evaluate(() => window.__body.sel);
    check((await k.locator('.bodyrow [data-act="goBody"]').count()) === 1, "Progress has a Body row");
    await act(k, "goBody"); await ready(k); await k.waitForTimeout(300);
    const info = await k.evaluate(() => { const b = window.__body, c = document.querySelector(".bcanvas"); return { groups: b.atlas.groups.length, tris: b.atlas.idx.length / 3, hash: location.hash, tab: document.querySelector(".nav .on")?.dataset.nav, w: c.width, h: c.height }; });
    check(info.hash === "#body" && info.tab === "progress", "it opens the Body screen, with the Progress tab still lit", JSON.stringify(info));
    check(info.groups === 53 && info.tris > 150000 && info.w >= 300 && info.h >= 300, "the model loads: 53 named parts, about 200,000 triangles", JSON.stringify(info));
    await snap(k, "body");
    const hint0 = await k.locator(".bhint").count();
    // A few sessions are logged by now: every tracked muscle has a status worked out from them.
    const st = await k.evaluate(() => { const d = window.__body.data.st; return { sessions: d.sessions, n: d.order.length, units: Object.fromEntries(d.order.map((u) => [u, d.units[u].status + ":" + d.units[u].sets7 + ":" + d.units[u].fresh])), head: document.querySelector(".bhead").innerText }; });
    console.log("body statuses:", JSON.stringify(st));
    const quads = st.units.quads.split(":");
    check(st.sessions >= 1 && st.n === 21 && /^(starting|steady|growing|low)$/.test(quads[0]) && +quads[1] > 0, "the muscles your sessions reached get a status, with the sets that reached them counted", st.units.quads);
    const rowTags = await k.locator('.blist [data-act="bodyPick"]').evaluateAll((els) => els.map((e) => e.dataset.k + ":" + e.querySelector(".btag").innerText.trim()));
    const LABEL = { growing: "Growing", steady: "Holding", stalled: "Stalled", over: "Overreaching", low: "Under-dosed", fading: "Fading", starting: "Starting", none: "No data" };
    check(rowTags.length === 21 && rowTags.every((r) => { const [u, tag] = r.split(":"); return LABEL[st.units[u].split(":")[0]] === tag; }) && st.head.length > 20, "every tracked muscle is listed with that status, under a plain-words summary", rowTags.slice(0, 4).join(" "));
    // Pick from the list: the card opens with the numbers behind the colour.
    await act(k, "bodyPick", '[data-k="quads"]'); await k.locator("#bodysel").waitFor();
    const card = await k.locator("#bodysel").innerText();
    check((await sel()) === "quads" && /Quads/.test(card) && /sets a week, last 4 weeks/.test(card) && /Last trained/.test(card) && /Walking Lunge/.test(card), "picking a muscle shows its sets a week, when it was last trained and the lifts behind it", card.replace(/\n/g, " | ").slice(0, 260));
    check(await k.evaluate(() => { const b = window.__body, id = b.atlas.groups.find((g) => g.key === "quads").id; return b.view.selected.includes(id) && b.view.dim > 0; }), "and the model lights that muscle and dims the rest");
    await snap(k, "body-picked");
    check(hint0 === 1 && (await k.locator(".bhint").count()) === 0 && (await k.evaluate(() => localStorage.getItem("spotter.bodyhint"))) === "1", "the drag-to-turn hint shows once and goes away at the first pick");
    const zoomed = await k.evaluate(() => window.__body.view.cam.dist);
    await act(k, "bodyClear"); check((await sel()) === null && (await k.locator("#bodysel").count()) === 0 && zoomed < 0.9 && (await k.evaluate(() => window.__body.view.cam.dist)) === 1, "closing the card steps back out to the whole body", String(zoomed));
    // Tap the model itself.
    const spot = await k.evaluate(() => { const b = window.__body, c = document.querySelector(".bcanvas").getBoundingClientRect();
      for (let fy = 0.3; fy < 0.8; fy += 0.025) for (let fx = 0.3; fx < 0.7; fx += 0.025) { const g = b.view.pick(c.width * fx, c.height * fy), grp = b.atlas.groups.find((q) => q.id === g); if (grp && grp.layer === 1 && b.data.st.units[grp.key]) return { x: c.left + c.width * fx, y: c.top + c.height * fy, key: grp.key }; }
      return null; });
    check(!!spot, "the model is drawn: a muscle is found under the pointer");
    await k.mouse.click(spot.x, spot.y); await k.waitForTimeout(250);
    check((await sel()) === spot.key && (await k.locator("#bodysel").count()) === 1, "tapping a muscle on the model opens its card", spot.key + " -> " + (await sel()));
    await k.waitForTimeout(450); await k.mouse.click(spot.x, spot.y); await k.waitForTimeout(250);   // a second tap inside 320 ms is a double tap, which resets the view instead
    check((await sel()) === null, "tapping it again lets go");
    await k.waitForTimeout(450); await k.mouse.move(spot.x, spot.y); await k.mouse.down(); await k.mouse.move(spot.x + 60, spot.y, { steps: 5 }); await k.mouse.up();
    const turned = await k.evaluate(() => window.__body.view.cam.yaw);
    await k.waitForTimeout(450); await k.mouse.dblclick(spot.x, spot.y); await k.waitForTimeout(200);
    const home = await k.evaluate(() => [window.__body.view.cam.yaw, window.__body.view.home.yaw, window.__body.sel]);
    check(Math.abs(turned - home[1]) > 0.2 && Math.abs(home[0] - home[1]) < 0.01 && home[2] !== undefined, "dragging turns the model, and a double tap puts it back", JSON.stringify([turned, home]));
    if (await sel()) await act(k, "bodyClear");
    // Recovery view: the legs were trained minutes ago.
    await act(k, "bodyLens", '[data-v="recovery"]');
    const recText = await k.locator(".bhead").innerText(), busy = Object.keys(st.units).filter((u) => st.units[u].endsWith(":rebuilding"));
    check(busy.length > 0 && /^Rebuilding:/.test(recText) && (await k.locator('.blegend [data-v="rebuilding"] b').innerText()) === String(busy.length), "the recovery view names what is still rebuilding from the last session", recText.slice(0, 160));
    await act(k, "bodyFilter", '[data-v="rebuilding"]');
    const shown = await k.locator('.blist [data-act="bodyPick"]').count();
    check(shown === busy.length && shown < 21 && (await k.evaluate(() => window.__body.filter)) === "rebuilding", "tapping a legend chip filters the list and the model to that state", String(shown));
    await act(k, "bodyLens", '[data-v="progress"]');
    // Skeleton and organs.
    await act(k, "bodyLayer", '[data-v="bone"]'); await see(k, "Your skeleton");
    await act(k, "bodyPick", '[data-k="leg_bones"]');
    check(/sets through it/.test(await k.locator("#bodysel").innerText()) && (await k.evaluate(() => window.__body.view.show.bone && !window.__body.view.show.muscle)), "the skeleton shows which bones took load this week");
    await act(k, "bodyLayer", '[data-v="organ"]'); await see(k, "Your systems this week");
    await act(k, "bodyPick", '[data-k="sys:heart"]');
    const heart = await k.locator("#bodysel").innerText();
    check(/Cardio, last 7 days/.test(heart) && /\d+ of 150/.test(heart) && /Not a medical check/.test(heart), "the heart card reads the week's cardio against the 150-minute target, and says it is not a medical check", heart.replace(/\n/g, " | ").slice(0, 200));
    await act(k, "bodyPick", '[data-k="sys:brain"]');
    check(/Sleep, 1 night logged this week\s+7h 30m/.test(await k.locator("#bodysel").innerText()), "the brain card shows the sleep you logged, and how many nights it is going on", (await k.locator("#bodysel").innerText()).replace(/\n/g, " | ").slice(0, 160));
    await snap(k, "body-organs");
    // Shape: measurements reshape the model.
    await act(k, "bodyLayer", '[data-v="shape"]'); await see(k, "Your shape");
    check((await k.evaluate(() => Object.values(window.__bodyScales()).every((v) => v[0] === 1 && v[1] === 1))) && /reference body: an adult man.*Add your height/s.test(await k.locator(".tp-wrap").innerText()), "with a weight but no height the model stays the reference body, and says why");
    await act(k, "bodyMeasure"); await k.fill("#bmft", "5"); await k.fill("#bmin", "11"); await k.fill("#bm_waist", "38"); await act(k, "bodyMeasureSave");
    s = await state(k);
    const waistRow = s.body.find((x) => x.kind === "waist");
    check(waistRow && waistRow.value === 38 && waistRow.unit === "in" && Math.abs(s.me.height_cm - 180.3) < 0.2, "height and a waist measurement are saved", JSON.stringify(waistRow) + " " + s.me.height_cm);
    let sc = await k.evaluate(() => window.__bodyScales());
    check(Math.abs(sc.waist[0] - 1.192) < 0.02 && sc.arm[0] > 1.02 && sc.arm[0] < 1.08, "the model's waist follows the tape, and the arms follow body weight", JSON.stringify([sc.waist, sc.arm]));
    check(await k.evaluate(() => window.__body.fitKey === JSON.stringify(window.__bodyScales())), "and the model is redrawn at that shape");
    check(/reshaped to your numbers/.test(await k.locator(".tp-wrap").innerText()), "and the screen says the model is now reshaped to your numbers");
    await k.locator('[data-chg="bodyFit"]').click(); await k.waitForTimeout(200);
    check((await k.evaluate(() => Object.values(window.__bodyScales()).every((v) => v[0] === 1))) && /Fitting is switched off/.test(await k.locator(".tp-wrap").innerText()), "Fit the model to me can be switched off");
    await k.locator('[data-chg="bodyFit"]').click(); await k.waitForTimeout(200);
    check((await state(k)).me.settings.body_fit === true, "and back on");
    // Photo scan: read on the phone, nothing sent, only proportions kept.
    const sent = []; const watch = (r) => sent.push(r.method() + " " + r.url()); k.on("request", watch);
    const pick = async (view, file) => { const [fc] = await Promise.all([k.waitForEvent("filechooser"), tap(k, `#sheet [data-act="scanPick"][data-view="${view}"]`)]); await fc.setFiles(path.join(ROOT, "tests/e2e/fixtures", file)); };
    await act(k, "bodyScan"); await see(k, "For a good read");
    check(/not saved and not sent anywhere/.test(await k.locator("#sheet").innerText()) && /cannot see muscle, fat/.test(await k.locator("#sheet").innerText()), "the scan says up front what a photo can and cannot do, and that it stays on the phone");
    await pick("front", "body-front.jpg");
    await k.getByText("Check the lines").first().waitFor({ timeout: 90000 });
    const rows = await k.locator("#scanrows .kv").evaluateAll((els) => els.map((e) => e.querySelector("span").innerText.trim()).join(","));
    check(rows === "Shoulders,Chest,Waist,Hips,Thigh,Calf" && (await k.locator("#scansvg circle.grab").count()) === 16, "a front photo is read into six measuring lines you can check: trunk and legs, not arms", rows);
    await snap(k, "body-scan-lines");
    // drag the right end of the waist line outward: the number follows
    const before = await k.locator("#scanrows .kv").nth(2).innerText();
    await k.locator("#scanbox").scrollIntoViewIfNeeded();
    const g2 = await k.evaluate(() => { const svg = document.getElementById("scansvg"), r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, c = [...svg.querySelectorAll("circle.grab")].find((c) => +c.dataset.n === 2 && +c.dataset.e === 1); return { x: r.left + (c.cx.baseVal.value / vb.width) * r.width, y: r.top + (c.cy.baseVal.value / vb.height) * r.height }; });
    await k.mouse.move(g2.x, g2.y); await k.mouse.down(); await k.mouse.move(g2.x + 14, g2.y, { steps: 4 }); await k.mouse.up();
    const after = await k.locator("#scanrows .kv").nth(2).innerText();
    check(before !== after && /Waist/.test(after), "dragging a line end changes that measurement", before.replace(/\n/g, " ") + " -> " + after.replace(/\n/g, " "));
    await k.mouse.move(g2.x + 14, g2.y); await k.mouse.down(); await k.mouse.move(g2.x, g2.y, { steps: 4 }); await k.mouse.up();
    await pick("side", "body-side.jpg");
    await k.getByText("Check the side").first().waitFor({ timeout: 60000 });
    const rowsSide = await k.locator("#scanrows .kv").evaluateAll((els) => els.map((e) => e.querySelector("span").innerText.trim()).join(","));
    check(rowsSide === "Chest,Waist,Hips,Calf", "a side photo adds depth at the chest, waist, hips and calf", rowsSide);
    await act(k, "scanSave"); await k.locator("#sheet").waitFor({ state: "detached" });
    k.off("request", watch);
    s = await state(k);
    const scan = s.me.settings.bodyscan, raw = await k.evaluate(() => Object.values(localStorage).join("").length);
    check(scan && Object.keys(scan.w).sort().join() === "calf,chest,hips,shoulders,thigh,waist" && Object.keys(scan.d).sort().join() === "calf,chest,hips,waist" && Object.values(scan.w).every((v) => v > 0.03 && v < 0.4), "what is kept from the photos is ten proportions, as shares of height", JSON.stringify(scan));
    check(!/data:image|base64/.test(JSON.stringify(s)) && raw < 400000, "no picture is stored on the phone", String(raw));
    const bad = sent.filter((r) => !/^GET (http:\/\/127\.0\.0\.1:4173\/|blob:|data:)/.test(r)), own = sent.filter((r) => /\/assets\/scan\//.test(r));
    check(own.length >= 3 && bad.length === 0, "and nothing is sent anywhere while it is read: the only requests fetch the scanner's own files from the app", bad.slice(0, 4).join(" | ") + " of " + sent.length);
    sc = await k.evaluate(() => window.__bodyScales());
    // The photos are of the model drawn with hips x1.12, shoulders x1.04, waist x1.25 across and deep.
    check(Math.abs(sc.hips[0] - 1.12) < 0.08 && Math.abs(sc.shoulders[0] - 1.04) < 0.08 && Math.abs(sc.hips[1] - 1.12) < 0.1, "the model takes the photo's hips and shoulders, within a few percent of what was drawn", JSON.stringify([sc.hips, sc.shoulders]));
    check(Math.abs((sc.waist[0] + sc.waist[1]) / 2 - 1.192) < 0.02 && sc.waist[0] > sc.waist[1], "where there is a tape too, the tape sets the size and the photo the shape", JSON.stringify(sc.waist));
    check(sc.arm[0] > 1.02 && sc.arm[0] < 1.08, "arms still follow body weight: a photo is not trusted for them", JSON.stringify(sc.arm));
    const shape = await k.locator(".tp-wrap").innerText();
    check(/38 in · tape, shape from photo/.test(shape) && /across · photo/.test(shape) && /never stored or sent/.test(shape), "Your shape says where each number came from", shape.replace(/\n/g, " | ").slice(0, 400));
    await snap(k, "body-shape");
    await act(k, "bodyScanClear");
    s = await state(k);
    check(!s.me.settings.bodyscan && Math.abs((await k.evaluate(() => window.__bodyScales())).waist[0] - 1.192) < 0.02, "the scan can be removed, and the tape takes over again");
    // A bad number in the measurements sheet saves nothing: not even the good fields before it.
    await act(k, "bodyMeasure"); await k.fill("#bm_chest", "44"); await k.fill("#bm_waist", "999"); await act(k, "bodyMeasureSave");
    await k.locator(".toast").filter({ hasText: "Check waist" }).waitFor();
    s = await state(k);
    check(!s.body.some((x) => x.kind === "chest") && s.body.find((x) => x.kind === "waist").value === 38 && (await k.locator("#sheet #bm_waist").count()) === 1, "a waist of 999 is refused and nothing is saved, not the chest typed above it either");
    await k.fill("#bm_waist", "39"); await act(k, "bodyMeasureSave"); await k.locator("#sheet").waitFor({ state: "detached" });
    s = await state(k);
    check(s.body.find((x) => x.kind === "chest")?.value === 44 && s.body.filter((x) => x.kind === "waist").length === 1 && s.body.find((x) => x.kind === "waist").value === 39, "with the waist corrected, both are saved", JSON.stringify(s.body.filter((x) => x.kind !== "weight")));
    // Fill the screen and back.
    await act(k, "bodyBig"); await k.waitForTimeout(250);
    const big = await k.evaluate(() => { const r = document.getElementById("bodystage").getBoundingClientRect(); return { on: document.documentElement.classList.contains("bodybig"), h: Math.round(r.height), vh: innerHeight, w: Math.round(r.width), vw: innerWidth }; });
    check(big.on && big.h >= big.vh - 2 && big.w === big.vw, "the model can fill the screen", JSON.stringify(big));
    await snap(k, "body-big");
    await act(k, "bodyBig"); await k.waitForTimeout(200);
    check(!(await k.evaluate(() => document.documentElement.classList.contains("bodybig"))), "and go back to the page");
    // How it works: the rules, the limits, and where the numbers come from.
    await act(k, "bodyHow"); await see(k, "Where the numbers come from");
    const how = await k.locator("#sheet").innerText();
    check((await k.locator("#sheet .bsrc a[href^=\"https://\"]").count()) >= 10 && /It is not a scan of you/.test(how) && /None of this is medical advice/.test(how) && /BodyParts3D/.test(how), "How this works lists the rules, the limits, the studies with links, and credits the anatomy", String(await k.locator("#sheet .bsrc a").count()));
    await tap(k, "#sheet [data-close]");
    // Leaving lets go of the model.
    await act(k, "bodyBack"); await see(k, "Lifts");
    check(await k.evaluate(() => window.__body.view === null && !document.querySelector(".bcanvas")), "leaving the screen lets go of the 3D view");
    // When the model file cannot be fetched, the screen says so and the rest still works.
    {
      const g = await k.context().newPage(); g.errors = []; g.on("pageerror", (e) => g.errors.push(e.message));
      await g.route("**/assets/body/atlas-1.bin", (r) => r.abort());
      await g.goto(APP + "#body"); await g.getByText("The model did not load.").waitFor({ timeout: 15000 });
      check((await g.locator('.blist [data-act="bodyPick"]').count()) === 21, "if the model file cannot be fetched the screen says so, and the muscle list still works");
      await g.unroute("**/assets/body/atlas-1.bin"); await g.locator('[data-act="bodyRetry"]').click(); await ready(g);
      check(await g.evaluate(() => window.__body.state === "ready"), "Try again loads it");
      check(g.errors.length === 0, "with no page errors", g.errors.join(" | "));
      await g.close();
    }
    // The 3D check is made once, not on every redraw: browsers keep about 16 WebGL contexts and drop the oldest, the model's.
    {
      const g = await k.context().newPage(); g.errors = []; g.on("pageerror", (e) => g.errors.push(e.message));
      await g.addInitScript(() => { window.__gl2 = 0; window.__failGl = false; const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { if (kind === "webgl2") { window.__gl2++; if (window.__failGl && this.className === "bcanvas") return null; } return real.call(this, kind, ...rest); }; });
      await g.goto(APP + "#body"); await ready(g);
      await g.evaluate(() => { for (let i = 0; i < 40; i++) document.querySelector(`[data-act="bodyLens"][data-v="${i % 2 ? "progress" : "recovery"}"]`).click(); });
      await g.waitForTimeout(400);
      const gl = await g.evaluate(() => ({ asked: window.__gl2, lost: window.__body.view.gl.isContextLost() }));
      check(gl.asked <= 2 && !gl.lost, "40 fast taps on the Body screen ask for no more WebGL contexts, and the model is still drawn", JSON.stringify(gl));
      // If the model's own canvas cannot get a context, the screen says so once and stops trying.
      await g.evaluate(() => { location.hash = "#progress"; }); await g.getByText("Lifts").first().waitFor();
      await g.evaluate(() => { window.__failGl = true; window.__gl2 = 0; location.hash = "#body"; });
      await g.getByText("This browser cannot draw the 3D model.").waitFor({ timeout: 15000 }); await g.waitForTimeout(500);
      const tries = await g.evaluate(() => window.__gl2);
      check(tries <= 2 && g.errors.length === 0 && (await g.locator('.blist [data-act="bodyPick"]').count()) === 21, "if the model cannot get a 3D context the screen says so once, with no retry loop and no page error", tries + " " + g.errors.join(" | "));
      await g.evaluate(() => { window.__failGl = false; }); await g.locator('.bmsg [data-act="bodyRetry"]').click(); await ready(g);
      check((await g.locator(".bmsg").count()) === 0 && !(await g.evaluate(() => window.__body.view.gl.isContextLost())), "Try again draws it once a context is available");
      await g.close();
    }
    // A browser with no 3D support still gets every list and card.
    {
      const g = await k.context().newPage(); g.errors = []; g.on("pageerror", (e) => g.errors.push(e.message));
      await g.addInitScript(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); }; });
      await g.goto(APP + "#body"); await g.getByText("This browser cannot draw the 3D model.").waitFor({ timeout: 15000 });
      await g.locator('[data-act="bodyPick"][data-k="quads"]').click();
      check(/Quads/.test(await g.locator("#bodysel").innerText()) && g.errors.length === 0 && (await g.locator('.bmsg [data-act="bodyRetry"]').count()) === 0, "a browser that cannot draw 3D still gets the lists and cards, with no pointless Try again", g.errors.join(" | "));
      await g.close();
    }
  }

  // Plans and the editor
  await tap(k, '[data-nav="plans"]'); await see(k, "Running now"); await snap(k, "plans");
  await act(k, "planFocus", '[data-v="strength"]');
  check((await k.locator('[data-act="planDetail"]').count()) === 3, "filtering plans by Strength leaves the two strength plans");
  await act(k, "editPlan"); await see(k, "Edit plan");
  check((await k.locator('[data-act="edFold"]').count()) >= 3 && (await k.locator('input[data-chg="edSets"]').count()) < 12, "the plan editor shows one folded row per day, with only one day open");
  if (!(await k.locator('input[data-chg="edSets"][data-k="legs_a.lunge"]').count())) await act(k, "edFold", '[data-s="legs_a"]');
  await k.locator('input[data-chg="edSets"][data-k="legs_a.lunge"]').waitFor();
  // Primary or accessory
  await tap(k, '[data-act="edRole"][data-k="legs_a.crunch"]');
  let rl = (await state(k)).blocks.find((b) => b.status === "active").plan.sessions[0].slots.find((x) => x.key === "legs_a.crunch");
  check(rl.role === "primary" && (await k.locator('input[data-chg="edSets"][data-k="legs_a.crunch"]').inputValue()) === "4", "an accessory lift can be made a primary lift, and takes that role's sets");
  await tap(k, '[data-act="edRole"][data-k="legs_a.crunch"]');
  rl = (await state(k)).blocks.find((b) => b.status === "active").plan.sessions[0].slots.find((x) => x.key === "legs_a.crunch");
  check(rl.role === "accessory" && (await k.locator('input[data-chg="edSets"][data-k="legs_a.crunch"]').inputValue()) === "3", "and switched back to accessory");
  { // Supersets: pair lifts in a day from the editor, take one out, and letters stay in order
    const slots = async (key) => (await state(k)).blocks.find((b) => b.status === "active").plan.sessions.find((x) => x.key === key).slots;
    const before = (await slots("legs_a")).map((x) => x.key);
    const ss = async (key) => (await slots(key)).map((x) => x.key.split(".")[1] + (x.superset ? ":" + x.superset : "")).join(" ");
    await tap(k, '[data-act="edSuper"][data-k="legs_a.lunge"]'); await see(k, "is on its own");
    await tap(k, '#sheet [data-act="edPair"][data-w="legs_a.crunch"]');
    let now = await ss("legs_a");
    check(/^lunge:A crunch:A hip_thrust /.test(now), "two lifts paired in the editor share a superset letter and sit back to back", now);
    check((await k.locator('.ssbtn.on[data-k="legs_a.lunge"]').innerText()).trim() === "Superset A", "and the editor shows the superset on the lift");
    await tap(k, '[data-act="edSuper"][data-k="legs_a.calf"]'); await tap(k, '#sheet [data-act="edPair"][data-w="legs_a.lunge"]');
    now = await ss("legs_a");
    check(/^lunge:A crunch:A calf:A hip_thrust /.test(now), "a third lift can join a superset and moves to the end of it", now);
    await tap(k, '[data-act="edSuper"][data-k="legs_a.calf"]'); await see(k, "is in superset A with"); await act(k, "edUnpair");
    now = await ss("legs_a");
    check(/^lunge:A crunch:A calf hip_thrust /.test(now), "a lift can be taken out of a superset", now);
    await tap(k, '[data-act="edSuper"][data-k="legs_a.crunch"]'); await act(k, "edUnpair");
    now = await ss("legs_a");
    check(!/:A/.test(now), "a superset left with one lift is dropped", now);
    // A new pair above an older one: the letters run A, B from the top of the day.
    if (!(await k.locator('[data-act="edSuper"][data-k="upper_1.row"]').count())) await act(k, "edFold", '[data-s="upper_1"]');
    await tap(k, '[data-act="edSuper"][data-k="upper_1.pulldown"]'); await tap(k, '#sheet [data-act="edPair"][data-w="upper_1.row"]');
    now = await ss("upper_1");
    check(/pulldown:A row:A .*curl:B pushdown:B/.test(now), "superset letters run A, B from the top of the day", now);
    await setState(k, (st, a) => {
      const b = st.blocks.find((x) => x.status === "active"), la = b.plan.sessions.find((x) => x.key === "legs_a"), u1 = b.plan.sessions.find((x) => x.key === "upper_1");
      la.slots.sort((x, y) => a.indexOf(x.key) - a.indexOf(y.key)); la.slots.forEach((x) => { delete x.superset; });
      u1.slots.forEach((x) => { const n = x.key.split(".")[1]; if (n === "curl" || n === "pushdown") x.superset = "A"; else delete x.superset; });
    }, before);
    await k.goto(APP + "#editor"); await see(k, "Edit plan");
  }
  // How the weeks run: build then heavy, or straight
  await k.goto(APP + "#plans"); await act(k, "styleAsk");
  check((await k.locator('#sheet [data-act="styleDo"]').count()) === 2 && (await k.locator('#sheet .sizeopt.on').getAttribute("data-v")) === "phased", "a running hypertrophy plan offers Build then heavy or Straight, and starts on Build then heavy");
  await tap(k, '#sheet [data-act="styleDo"][data-v="straight"]');
  await setState(k, (st) => { const b = st.blocks.find((x) => x.status === "active"); b._was = b.position; b.position = 5 * b.plan.rotation.length; });
  await k.goto(APP + "#plans");
  check((await state(k)).blocks.find((b) => b.status === "active").plan.style === "straight" && /Week 6 of 8 · Straight hypertrophy/.test(await k.locator("#app").innerText()), "Straight keeps week 6 in the first phase");
  await act(k, "styleAsk"); await tap(k, '#sheet [data-act="styleDo"][data-v="phased"]');
  check(!(await state(k)).blocks.find((b) => b.status === "active").plan.style && !/Straight hypertrophy/.test(await k.locator("#app").innerText()), "and switching back restores the heavy phase");
  await setState(k, (st) => { const b = st.blocks.find((x) => x.status === "active"); b.position = b._was; delete b._was; });
  await act(k, "planDetail", '[data-id="upper-lower-4"]');
  check((await k.locator('#sheet [data-act="planStyle"]').count()) === 2, "starting a hypertrophy plan asks how the weeks should run");
  await tap(k, '#sheet [data-act="planStyle"][data-v="straight"]');
  check((await k.locator('#sheet .sizeopt.on[data-act="planStyle"]').getAttribute("data-v")) === "straight", "and remembers the choice");
  await snap(k, "plan-style", 390);
  await k.locator("#sheet [data-close]").first().click();
  await act(k, "editPlan"); await see(k, "Edit plan");
  if (!(await k.locator('input[data-chg="edSets"][data-k="legs_a.lunge"]').count())) await act(k, "edFold", '[data-s="legs_a"]');
  { // A lift the plan marks body weight, that you did on a machine last time, still gets a weight box
    await k.goto(APP + "#today"); await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift1").waitFor();
    const sk = (await state(k)).activities.find((x) => x.open).items[1].slot_key;
    await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
    await setState(k, (st, key) => { const b = st.blocks.find((x) => x.status === "active"), sl = b.plan.sessions.flatMap((s) => s.slots).find((y) => y.key === key); st._lw = { key, load: sl.load ?? null, inc: sl.increment ?? null }; sl.load = "bodyweight"; delete sl.increment;
      const t = new Date(Date.now() - 3 * 864e5).toISOString(); st.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "lw", block_id: null, started_at: t, ended_at: t, duration_s: 60, efforts: [1, 2].map((n) => ({ exercise_id: sl.exercise, kind: "work", seq: n, set_number: n, weight: 170, reps: 15 })) }); }, sk);
    await k.goto(APP + "#today"); await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift1").waitFor();
    const wv = await k.locator('#lift1 input[data-f="weight"]').first().inputValue().catch(() => null);
    check(+wv >= 170, "when the plan says body weight but you loaded the lift last time, the weight box is there, built from last time's weight", String(wv));
    await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
    await setState(k, (st) => { const b = st.blocks.find((x) => x.status === "active"), sl = b.plan.sessions.flatMap((s) => s.slots).find((y) => y.key === st._lw.key); if (st._lw.load) sl.load = st._lw.load; else delete sl.load; if (st._lw.inc != null) sl.increment = st._lw.inc; delete st._lw; st.activities = st.activities.filter((x) => x.title !== "lw"); });
  }
  { // Forgot to tap Finish yesterday: the session is saved for when the last set was, and today stays open
    await k.goto(APP + "#today");
    const p0 = (await state(k)).blocks.find((b) => b.status === "active").position;
    await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift0").waitFor();
    const w = k.locator('#lift0 input[data-f="weight"]').first(); if (await w.count() && !(await w.inputValue())) { await w.fill("40"); await w.blur(); }
    await act(k, "logSet", '[data-i="0"]'); await k.locator("#restchip").waitFor(); await tap(k, '#restchip [data-act="restSkip"]');
    const yday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(18, 0, 0, 0); return d.toISOString(); })();   // yesterday evening, local time
    const oid = (await state(k)).activities.find((x) => x.open).id;
    await setState(k, (st, t) => { const a = st.activities.find((x) => x.open); a.started_at = new Date(Date.parse(t) - 10 * 60e3).toISOString(); a.efforts.forEach((e) => { e.logged_at = t; }); }, yday);
    await k.goto(APP + "#today"); await see(k, "Your last set was");
    await act(k, "resume"); await k.locator("#lift0").waitFor(); await act(k, "finishAsk"); await act(k, "finishDo"); await tap(k, "#sheet [data-close]");
    const st = await state(k), fa = st.activities.find((x) => x.id === oid);
    check(Math.abs(Date.parse(fa.ended_at) - (Date.parse(yday) + 5 * 60e3)) < 2000 && fa.duration_s < 3600, "a session finished hours after its last set is saved as ending just after that set", fa.ended_at + " " + fa.duration_s);
    await k.goto(APP + "#today");
    const txt = await k.locator("#app").innerText(), bl = (await state(k)).blocks.find((b) => b.status === "active");
    const todayLocal = await k.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    check(!/Done for today/i.test(txt) && bl.last_done < todayLocal, "and today isn't marked as done", bl.last_done + " | " + txt.slice(0, 160).replace(/\n/g, " "));
    await setState(k, (st, a) => { st.activities = st.activities.filter((x) => x.id !== a.id); const b = st.blocks.find((x) => x.status === "active"); b.position = a.p; b.last_done = null; }, { id: fa.id, p: p0 });
  }
  { // On a normal phone, a resize (Safari's toolbar collapsing while you scroll) never moves the page
    await k.goto(APP + "#today"); await k.waitForTimeout(1300);   // let the page-load settle (pageshow) finish first
    await k.evaluate(() => { window.__scrolls = 0; const s = window.scrollTo.bind(window); window.scrollTo = (...a) => { window.__scrolls++; return s(...a); }; });
    const vp = k.viewportSize();
    await k.setViewportSize({ width: vp.width, height: vp.height - 60 }); await k.waitForTimeout(300);
    await k.setViewportSize(vp); await k.waitForTimeout(1300);
    check((await k.evaluate(() => window.__scrolls)) === 0 && !(await k.evaluate(() => document.documentElement.hasAttribute("data-duophone"))), "on a normal phone a resize causes no scroll nudge", String(await k.evaluate(() => window.__scrolls)));
  }
  { // The last session of a block, finished a day late: the block is done on the day the session really ended
    await k.goto(APP + "#today");
    const orig = JSON.stringify((await state(k)).blocks.find((b) => b.status === "active"));
    await setState(k, (st) => {
      const b = st.blocks.find((x) => x.status === "active"), rot = b.plan.rotation, len = rot.length;
      if (!rot[len - 1].session) rot[len - 1] = JSON.parse(JSON.stringify(rot.find((e) => e.session)));
      b.position = b.plan.weeks * len - 1; b.last_done = null;
    });
    await k.goto(APP + "#today");
    await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift0").waitFor();
    const w = k.locator('#lift0 input[data-f="weight"]').first(); if (await w.count() && !(await w.inputValue())) { await w.fill("40"); await w.blur(); }
    await act(k, "logSet", '[data-i="0"]'); await k.locator("#restchip").waitFor(); await tap(k, '#restchip [data-act="restSkip"]');
    const yday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(18, 0, 0, 0); return d.toISOString(); })();   // yesterday evening, local time
    const oid = (await state(k)).activities.find((x) => x.open).id;
    await setState(k, (st, t) => { const a = st.activities.find((x) => x.open); a.started_at = new Date(Date.parse(t) - 10 * 60e3).toISOString(); a.efforts.forEach((e) => { e.logged_at = t; }); }, yday);
    await k.goto(APP + "#today"); await act(k, "resume"); await k.locator("#lift0").waitFor(); await act(k, "finishAsk"); await act(k, "finishDo");
    await k.waitForTimeout(400); await k.locator("#sheet [data-close]").first().click().catch(() => {});
    const bd = (await state(k)).blocks.find((b) => b.id === JSON.parse(orig).id);
    const yLocal = await k.evaluate((t) => { const d = new Date(Date.parse(t) + 5 * 60e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }, yday);
    check(bd.status === "done" && bd.finished_on === yLocal && bd.last_done === yLocal, "a block whose last session is finished a day late is done on the day that session ended", JSON.stringify([bd.status, bd.finished_on, bd.last_done, yLocal]));
    await setState(k, (st, a) => { st.activities = st.activities.filter((x) => x.id !== a.id); const i = st.blocks.findIndex((x) => x.id === a.b.id); st.blocks[i] = Object.assign(a.b, { _d: 1 }); }, { id: oid, b: JSON.parse(orig) });
  }
  { // Skip a whole lift in a session, and skip a whole day from Today
    await k.goto(APP + "#today");
    const p0 = (await state(k)).blocks.find((b) => b.status === "active").position;
    await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift0").waitFor();
    await act(k, "skipLiftAsk", '[data-i="1"]'); await see(k, "The whole lift is marked skipped");
    await tap(k, '#sheet [data-act="skipWhy"]'); await tap(k, '#sheet [data-act="skipDo"][data-lift]');
    const o1 = (await state(k)).activities.find((x) => x.open), k1 = o1.items[1].slot_key, sk = o1.efforts.filter((e) => e.slot_key === k1);
    check(sk.length >= 2 && sk.every((e) => e.kind === "skip") && (await k.locator("#lift1.folded .tp-tile.skipd").count()) === 1 && /Skipped/.test(await k.locator("#lift1").innerText()), "one tap skips a whole lift: every set is marked skipped and it folds, without a trophy", String(sk.length));
    const w = k.locator('#lift0 input[data-f="weight"]').first(); if (await w.count() && !(await w.inputValue())) { await w.fill("40"); await w.blur(); }
    await act(k, "logSet", '[data-i="0"]'); await k.locator("#restchip").waitFor(); await tap(k, '#restchip [data-act="restSkip"]');
    await act(k, "skipLiftAsk", '[data-i="0"]'); await see(k, "What you logged stays"); await tap(k, '#sheet [data-act="skipDo"][data-lift]');
    const o2 = (await state(k)).activities.find((x) => x.open), k0 = o2.items[0].slot_key;
    check(o2.efforts.filter((e) => e.slot_key === k0 && e.kind === "work").length === 1 && o2.efforts.filter((e) => e.slot_key === k0 && e.kind === "skip").length >= 1 && (await k.locator("#lift0.folded .tp-tile.done").count()) === 1, "skipping the rest of a lift keeps the sets you did");
    await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
    const title = (await k.locator(".heroT").first().innerText()).trim(), pB = (await state(k)).blocks.find((b) => b.status === "active").position;
    await act(k, "skipDayAsk"); await see(k, "The plan moves on"); await tap(k, '#sheet [data-act="skipDayDo"]'); await k.waitForTimeout(200);
    const sB = await state(k), bB = sB.blocks.find((b) => b.status === "active");
    check(bB.position > pB && !sB.activities.some((x) => x.open) && /Skipped/.test(await k.locator(".wkday").nth(pB % bB.plan.rotation.length).innerText()), "Skip this day moves the plan on, logs nothing, and the week shows it skipped", title + " " + pB + ">" + bB.position + " " + (await k.locator(".wkday").allInnerTexts()).join("|").replace(/\n/g, " "));
    await setState(k, (st, p) => { const b = st.blocks.find((x) => x.status === "active"); b.position = p; }, p0);
  }
  { // Edit the plan while that day's session is open: the session follows, and logged sets stay put
    await k.goto(APP + "#today");
    const b0 = (await state(k)).blocks.find((b) => b.status === "active"), up = b0.plan.sessions.find((x) => x.key === b0.plan.rotation[b0.position % b0.plan.rotation.length].session) || b0.plan.sessions[0];
    await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift0").waitFor();
    const open0 = (await state(k)).activities.find((x) => x.open), s0 = open0.items[0].slot_key, s1 = open0.items[1].slot_key, s2 = open0.items[2].slot_key, n0 = open0.items.length;
    const w = k.locator('#lift0 input[data-f="weight"]').first(); if (await w.count() && !(await w.inputValue())) { await w.fill("40"); await w.blur(); }
    await act(k, "logSet", '[data-i="0"]'); await k.locator("#restchip").waitFor(); await tap(k, '#restchip [data-act="restSkip"]');
    const before = (await state(k)).activities.find((x) => x.open).items.map((i) => i.exercise_id);
    // In the plan: swap the lift already logged, swap one not started, remove one, add one
    await setState(k, (st, a) => { const b = st.blocks.find((x) => x.status === "active"), ses = b.plan.sessions.find((x) => x.slots.some((y) => y.key === a.s0));
      ses.slots.find((y) => y.key === a.s0).exercise = "Front_Barbell_Squat"; ses.slots.find((y) => y.key === a.s1).exercise = "Goblet_Squat";
      ses.slots = ses.slots.filter((y) => y.key !== a.s2); ses.slots.push({ key: ses.key + ".xnew", role: "accessory", exercise: "Plank", reps: Object.fromEntries(b.plan.phases.map((p) => [p.key, [30, 45]])), measure: "seconds", load: "bodyweight" }); }, { s0, s1, s2 });
    await k.goto(APP + "#log"); await k.locator("#lift0").waitFor();
    const open1 = (await state(k)).activities.find((x) => x.open), ids = open1.items.map((i) => i.exercise_id);
    check(ids[0] === before[0] && open1.efforts.length === 1, "a lift you've already logged today keeps its sets when the plan changes", ids[0]);
    check(ids[1] === "Goblet_Squat" && !open1.items.some((i) => i.slot_key === s2) && ids.includes("Plank") && open1.items.length === n0, "swaps, removals and new lifts in the plan show up in the open session", JSON.stringify(ids));
    await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
    await setState(k, (st, a) => { const b = st.blocks.find((x) => x.status === "active"); b.plan = a; }, b0.plan);
    await act(k, "editPlan"); await see(k, "Edit plan");
    if (!(await k.locator('input[data-chg="edSets"][data-k="legs_a.lunge"]').count())) await act(k, "edFold", '[data-s="legs_a"]');
  }
  // Tap a lift's name to swap it: opens on that lift's category, other categories one tap away
  await snap(k, "editor-names", 390);
  await tap(k, '.edlift[data-k="legs_a.crunch"]'); await k.locator("#excats").waitFor();
  const onCat = await k.locator("#excats .chip.on").innerText(), inCat = await k.locator("#exlist").innerText();
  check(onCat === "Core" && /Crunch/.test(inCat) && !/Bench Press/.test(inCat) && (await k.locator('#exlist [data-act="edPick"]').count()) > 15 && /Not on the list/.test(await k.locator("#sheet").innerText()), "tapping a lift's name opens the swap list on its own category, with a way to add your own", onCat);
  await snap(k, "swap-picker", 390);
  { // The i on a row shows what the lift is, and you can go back to the same list or take it
    await tap(k, '#exlist [data-act="pickInfo"][data-id="Plank"]'); await see(k, "Equipment");
    check(/Plank/.test(await k.locator("#sheet").innerText()) && (await k.locator('#sheet [data-act="edPick"][data-id="Plank"]').count()) === 1, "each lift in the swap list has an info button that explains it");
    await snap(k, "picker-info", 390);
    await tap(k, '#sheet [data-act="pickBack"]'); await k.locator("#excats").waitFor();
    check((await k.locator("#excats .chip.on").innerText()) === "Core" && (await k.locator('#exlist [data-act="edPick"]').count()) > 15, "Back to the list returns to the same category");
  }
  { // Search finds a lift by the name people use for it, words in any order
    await k.fill("#exq", "cable fly high to low"); await k.waitForTimeout(250);
    const hit = await k.locator("#exlist .pickrow").first().innerText();
    check(/Cable Crossover/.test(hit) && /also .*Cable Fly High-to-Low/.test(hit), "searching 'cable fly high to low' finds Cable Crossover and shows its other name", hit.replace(/\n/g, " "));
    await k.fill("#exq", "press db incline"); await k.waitForTimeout(250);
    check(/Incline Dumbbell Press/.test(await k.locator("#exlist").innerText()), "words can be in any order, and DB means dumbbell");
    await k.fill("#exq", ""); await k.waitForTimeout(250); await tap(k, '#excats [data-v="core"]');
  }
  await tap(k, '#excats [data-v="chest"]');
  check(/Bench Press/.test(await k.locator("#exlist").innerText()) && (await k.locator("#excats .chip.on").innerText()) === "Chest", "any other category is one tap away");
  await tap(k, '#excats [data-v="core"]'); await tap(k, '#exlist [data-act="edPick"][data-id="Plank"]');
  rl = (await state(k)).blocks.find((b) => b.status === "active").plan.sessions[0].slots.find((x) => x.key === "legs_a.crunch");
  check(rl.exercise === "Plank" && rl.role === "accessory", "picking one swaps the lift in place");
  await tap(k, '.edlift[data-k="legs_a.crunch"]'); await tap(k, '#exlist [data-act="edPick"][data-id="Cable_Crunch"]');
  const sets = k.locator('input[data-chg="edSets"][data-k="legs_a.lunge"]'); await sets.fill("5"); await sets.blur();
  await act(k, "edAdd", '[data-s="legs_a"]'); await k.fill("#exq", "hack squat"); await act(k, "edAddPick", '[data-id="Hack_Squat"]');
  await snap(k, "editor");
  s = await state(k);
  const la = s.blocks[0].plan.sessions[0];
  check(la.slots[0].sets === 5 && la.slots.some((x) => x.exercise === "Hack_Squat"), "the plan editor changes sets and adds a lift to your copy of the plan");
  await act(k, "edSaveAs"); await act(k, "edSaveDo");
  s = await state(k);
  check(s.programs.length === 1 && s.programs[0].slug.startsWith("my-"), "an edited plan can be saved as your own");

  // Settings: light mode, sizes
  await act(k, "goToday");
  const days = await k.locator(".wkday").count();
  check(days >= 3 && (await k.locator(".wkday.sel").count()) === 1, "Today shows the week as tabs, one per day of the plan");
  await k.locator(".wkday").nth(1).click();
  check(await k.locator(".wkday").nth(1).evaluate((e) => e.classList.contains("sel")), "tapping a day shows that day");
  if (await k.locator('[data-act="startNext"]').count()) {
    const before = (await state(k)).activities.length;
    await act(k, "startNext"); await k.goto(APP + "#today");
    check((await k.locator(".wkday").count()) >= 3, "the week tabs stay on Today while a session is in progress");
    await act(k, "cancelAsk"); await act(k, "discard");
    check((await state(k)).activities.length === before && (await k.locator('[data-act="resume"]').count()) === 0, "a session started by accident can be cancelled from Today");
  }
  {
    const b0 = (await state(k)).blocks.find((x) => x.status === "active");
    await k.goto(APP + "#plans"); await k.locator('[data-act="planDetail"]').last().click();
    await act(k, "planWeekAsk"); await act(k, "planStartAt", '[data-w="3"]');
    const s3 = await state(k), nb = s3.blocks.find((x) => x.status === "active");
    check(nb.position === 2 * nb.plan.rotation.length && nb.id !== b0.id, "a plan can be started part-way through, at the week you are on");
    await setState(k, (s, id) => { s.blocks = s.blocks.filter((x) => x.status !== "active"); s.blocks.find((x) => x.id === id).status = "active"; }, b0.id);
    await k.goto(APP + "#today");
  }
  if (await k.locator('[data-act="otherDay"]').count()) {
    await act(k, "otherDay");
    check((await k.locator('#sheet [data-act="weekStart"]').count()) >= 2, "Up next is a suggestion: you can pick a different day");
    await k.locator("#sheet [data-close]").first().click();
  }
  await k.goto(APP + "#calendar");
  check((await k.locator(".cald").count()) >= 28 && (await k.locator(".cald.lift").count()) >= 1, "the calendar shows the month with lifting days marked");
  await snap(k, "calendar");
  await k.locator('.cald[data-act="calDay"]').first().click();
  await snap(k, "calendar-day");
  check((await k.locator("#sheet .calrow").count()) >= 1, "tapping a day says what happened");
  await k.locator("#sheet [data-close]").first().click(); await k.goto(APP + "#today");
  await act(k, "goSettings");
  check((await k.locator('[data-act="setPage"]').count()) === 5 && (await k.locator("#setname").count()) === 0, "Settings is a short menu of topics");
  await act(k, "setPage", '[data-p="nogo"]'); check((await k.locator('[data-act="noGoAdd"]').count()) === 1, "the no-go list has its own page with an Add button");
  await act(k, "goSettings"); await act(k, "setPage", '[data-p="look"]'); await act(k, "setMode", '[data-v="light"]');
  check((await k.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "light", "light mode switches on");
  await act(k, "goSettings"); await snap(k, "settings-light"); await act(k, "goToday"); await snap(k, "today-light");
  await act(k, "goSettings"); await act(k, "setPage", '[data-p="look"]'); await act(k, "setMode", '[data-v="dark"]'); await act(k, "goSettings"); await act(k, "goToday");

  // ============================================================ accounts and sync
  await tap(k, '[data-nav="friends"]'); await see(k, "Sign in to train with friends"); await snap(k, "friends-signed-out");
  await act(k, "signIn"); await signIn(k, "kevin@example.test");
  await k.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).sync.at > 0, null, { timeout: 15000 });
  s = await state(k);
  check(!s.sync.error, "first sync after sign-in succeeds", s.sync.error || "");
  const n = (q) => +sql(q);
  const localEfforts = s.activities.reduce((t, x) => t + x.efforts.length, 0);
  check(n("select count(*) from activities") === 8 && n("select count(*) from efforts") === localEfforts && localEfforts === 94, "all eight sessions and all 94 sets and efforts reached the database", sql("select (select count(*) from activities) || ' / ' || (select count(*) from efforts)") + " local " + localEfforts);
  check(n("select count(*) from session_checkins") === 2 && n("select count(*) from blocks") === 1 && n("select count(*) from block_changes") === 1 && n("select count(*) from programs") === 1, "check-ins, the block, the swap record and the saved plan synced");
  check(sql("select no_go->0->>'exercise_id' from profile_private") === "Barbell_Hip_Thrust" && sql("select settings->>'focus' from profile_private") === "hypertrophy", "profile, no-go list and settings synced");
  check(n("select count(*) from exercises where source = 'user'") === 1 && n("select count(*) from nutrition_targets") === 1 && n("select count(*) from body_metrics") === 3 && n("select count(*) from daily_health") === 1 && n("select count(*) from saved_links where tried_on is not null") === 1, "custom lift, eating target, weight, waist, chest, sleep and the saved link synced");
  check(sql("select value::float || unit from body_metrics where kind = 'waist'") === "39in" && Math.abs(+sql("select height_cm from profile_private") - 180.3) < 0.2 && sql("select coalesce(settings->>'body_fit', '') || '/' || coalesce(settings->>'bodyscan', 'none') from profile_private") === "true/none",
    "the Body screen's tape measurement and height sync to your private rows; a removed scan leaves nothing behind", sql("select value::float || unit from body_metrics where kind = 'waist'") + " " + sql("select height_cm from profile_private") + " " + sql("select coalesce(settings->>'body_fit', '') || '/' || coalesce(settings->>'bodyscan', 'none') from profile_private"));

  // Groups
  await see(k, "Start one, or join with a code");
  await act(k, "grCreate"); await k.fill("#grname", "Saturday Lifters"); await act(k, "grCreateDo");
  await act(k, "grInvite"); await k.locator("#sheet .code").waitFor();
  const code = (await k.locator("#sheet .code").innerText()).trim();
  check((await k.locator('#sheet [data-act="grShare"]').count()) === 1 && (await k.locator('#sheet [data-act="grCopy"]').count()) === 1, "Invite opens from the top of Friends with the code, share and copy");
  await k.keyboard.press("Escape"); if (await k.locator("#sheet").count()) await k.evaluate(() => document.querySelector("#sheet [data-close], #sheet .ibtn")?.click());
  check(/^[A-HJKMNP-Z2-9]{6}$/.test(code), "creating a group gives a six-character code", code);

  const j = await phone(browser, "jake"); pages.push(j);
  await onboard(j, "Jake", { focus: "hypertrophy", days: 3, start: false });
  await tap(j, '[data-nav="friends"]'); await act(j, "signIn"); await signIn(j, "jake@example.test");
  await see(j, "Start one, or join with a code");
  await act(j, "grJoin"); await j.fill("#grcode", "zzzzzz"); await act(j, "grJoinDo"); await see(j, "No group has that code"); ok("a wrong code is refused with a plain message");
  await j.fill("#grcode", code.toLowerCase()); await act(j, "grJoinDo");
  await see(j, "Saturday Lifters"); await see(j, "Kevin · Legs A");
  check(await j.getByText("Dumbbell Walking Lunge").first().isVisible(), "Jake joins with the code and sees Kevin's session with sets and weights");
  check((await j.getByText("Good start").count()) > 0, "the line Kevin wrote for friends shows on the feed");
  check((await j.locator("body").innerText()).indexOf("Solid") < 0 && n("select count(*) from session_checkins") === 2, "Kevin's private rating is not on Jake's screen");
  await snap(j, "friends-feed");
  await j.locator('[data-act="react"][data-e="💪"]').first().click();
  await j.locator('[data-act="cmtOpen"]').first().click(); await j.fill("#cmtbody", "Strong week"); await act(j, "cmtSend");
  await see(j, "Strong week");
  check(n("select count(*) from reactions") === 1 && n("select count(*) from comments") === 1, "Jake's reaction and comment are saved");

  // Kevin shares his plan as a group block; Jake runs it
  await act(k, "frReload"); await see(k, "Strong week"); ok("Kevin sees Jake's comment");
  check((await k.locator('[data-act="gbShareAsk"]').count()) === 0 && (await k.locator('[data-act="grPlans"]').count()) === 1, "the group page links to a plans page and keeps plans out of the feed");
  await act(k, "grPlans"); await see(k, "Share mine");
  await act(k, "gbShareAsk"); await k.fill("#gbtitle", "Old plan"); await act(k, "gbShareDo"); await see(k, "Old plan");
  await act(k, "gbShareAsk"); await k.fill("#gbtitle", "Block 2 together"); await act(k, "gbShareDo");
  await see(k, "Block 2 together");
  check((await k.locator('[data-act="gbDropAsk"]').count()) === 2 && /Nobody is running it right now/.test(await k.locator("#app").innerText()), "sharing a new plan leaves the old one listed as not in use, with a way to remove it");
  await k.locator('.glass:has-text("Old plan") [data-act="gbDropAsk"]').click(); await tap(k, '#sheet [data-act="gbDropDo"]');
  await k.waitForFunction(() => !/Old plan/.test(document.querySelector("#app").innerText) && /Block 2 together/.test(document.querySelector("#app").innerText));
  check(n("select count(*) from group_blocks") === 1, "the person who shared a plan can take it out of the group");
  await act(k, "grFeed");
  await act(j, "frReload"); await see(j, "Plans friends are running"); await act(j, "grPlans"); await see(j, "Block 2 together");
  await act(j, "gbJoin"); await see(j, "Jump to week 2"); ok("joining late offers week 1 or the group's current week");
  await act(j, "gbJoinDo", '[data-w="1"]'); await see(j, "Up next");
  s = await state(j);
  check(s.blocks[0].group_block_id && s.blocks[0].plan.sessions[0].slots.some((x) => x.exercise === "Hack_Squat"), "Jake gets his own copy of Kevin's edited plan");
  await act(j, "start"); await see(j, "Walking Lunge DB");
  await j.locator("#lift0 input[data-f=weight]").fill("40"); await j.locator("#lift0 input[data-f=weight]").blur(); await act(j, "logSet", '[data-i="0"]');
  await act(j, "swapOpen", '[data-i="1"]'); await act(j, "swapPick", '[data-id="Single_Leg_Glute_Bridge"]'); await act(j, "swapDo", '[data-scope="block"]');
  await act(j, "finishAsk"); await act(j, "finishDo"); await tap(j, "#sheet [data-close]");
  await j.waitForFunction(() => { const st = JSON.parse(localStorage.getItem("spotter.v1")); return st.activities.every((x) => !x._d) && st.blocks.every((b) => !b._d); }, null, { timeout: 15000 });
  s = await state(k);
  check(s.blocks[0].plan.sessions[0].slots[1].exercise === "Barbell_Glute_Bridge", "Jake's swap did not touch Kevin's plan");
  { // Every verdict the app can write must be allowed by the database, or the session never syncs
    let okAll = true, bad = "";
    for (const v of ["first", "beat", "held", "big_jump", "down", "back"]) { try { sql(`update efforts set verdict='${v}' where id = (select id from efforts where kind='work' limit 1)`); } catch (e) { okAll = false; bad = v; } }
    check(okAll, "the database accepts every verdict the app writes, including First week back", bad);
  }
  await tap(k, '[data-nav="today"]'); await tap(k, '[data-nav="friends"]'); await act(k, "frReload");
  await see(k, "Jake · Legs A"); await snap(k, "friends-group");
  { // Tap a friend's workout to see all of it
    await setState(j, () => {}); const jid = n("select count(*) from efforts e join activities a on a.id=e.activity_id where a.title='Legs A' and e.kind='work'");
    const cardSel = '.feed:has-text("Jake · Legs A")';
    check((await k.locator(cardSel + ' [data-act="feedOpen"]').getAttribute("aria-expanded")) === "false", "(setup) a friend's workout starts folded");
    await k.locator(cardSel + ' [data-act="feedOpen"]').click();
    const openTxt = await k.locator(cardSel).innerText();
    check((await k.locator(cardSel + ' [data-act="feedOpen"]').getAttribute("aria-expanded")) === "true" && (await k.locator(cardSel + " .feedstats div").count()) >= 2 && (await k.locator(cardSel + " .feedlifts li").count()) >= 1 && /40 lb × 6/.test(openTxt) && /1 set/.test(openTxt) && !/more lifts/.test(openTxt), "tapping a friend's workout opens the whole thing: totals, then each lift with its sets spelled out", openTxt.replace(/\n/g, " ").slice(0, 200));
    await k.locator('.feed:has-text("You · Legs A") [data-act="feedOpen"]').first().click(); await k.locator('.feed:has-text("You · Legs A") .feedlifts').first().scrollIntoViewIfNeeded();
    await snap(k, "friends-feed-open"); await k.locator('.feed:has-text("You · Legs A") [data-act="feedOpen"]').first().click();
    await k.locator(cardSel + ' [data-act="feedOpen"]').click();
    check((await k.locator(cardSel + ' [data-act="feedOpen"]').getAttribute("aria-expanded")) === "false", "and tapping again folds it");
  }
  await act(k, "grPlans"); await see(k, "Week 1"); await snap(k, "friends-plans");
  ok("Kevin sees Jake's session, and on the plans page which week Jake is on");
  await act(k, "grFeed");

  // Per-group privacy
  await act(k, "grPrivacy"); await see(k, "session names only");
  await act(j, "goToday").catch(() => {}); await tap(j, '[data-nav="friends"]'); await act(j, "frReload"); await see(j, "Kevin · Legs A");
  check((await j.locator(".feed", { hasText: "Kevin · Legs A" }).first().locator(".feedsets").count()) === 0, "names only: Jake still sees that Kevin trained, but not the sets");
  check((await j.locator(".feed", { hasText: "You · Legs A" }).first().locator(".feedsets").count()) === 1, "and Jake's own session still shows his own sets");
  await act(k, "grPrivacy"); await see(k, "full detail");

  // A new phone: sign in and everything comes back
  const k2 = await phone(browser, "kevin-new-phone"); pages.push(k2);
  await act(k2, "signIn"); await signIn(k2, "kevin@example.test");
  await see(k2, "Today");
  s = await state(k2);
  check(s.me.display_name === "Kevin" && s.me.settings.onboarded && s.blocks.length === 1 && s.activities.length === 8 && s.saved.length === 1, "signing in on a new phone restores the profile, the plan, all history and saved links, and skips setup");
  check(s.activities.find((x) => x.session_key === "legs_a").efforts.length >= 27 && s.activities.some((x) => x.checkin), "sets and private check-ins come back too");
  await k2.locator(".top .who b").waitFor();
  check(/Week 2/.test(await k2.locator(".top .who span").innerText()), "and the block picks up at the same week");

  // Offline: log with no connection, sync when it returns
  await j.context().setOffline(true);
  await tap(j, '[data-nav="add"]'); await act(j, "menuFree");
  await act(j, "addExercise"); await act(j, "addPick", '[data-id="Pushups"]');
  await j.locator("#lift0 input[data-f=reps]").fill("12"); await j.locator("#lift0 input[data-f=reps]").blur(); await act(j, "logSet", '[data-i="0"]');
  await act(j, "finishAsk"); await act(j, "finishDo"); await tap(j, "#sheet [data-close]");
  const before = n("select count(*) from activities");
  s = await state(j);
  check(s.activities.length === 2 && s.activities[1]._d === 1, "offline: the session is saved on the phone and waits");
  await j.context().setOffline(false);
  await j.evaluate(() => window.dispatchEvent(new Event("online")));
  await j.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).activities.every((x) => !x._d), null, { timeout: 15000 });
  check(n("select count(*) from activities") === before + 1, "back online: it syncs with nothing lost");

  // Deleting a session removes it everywhere
  await tap(j, '[data-nav="progress"]'); await j.locator('[data-act="actOpen"]').first().click(); await act(j, "actDelete"); await act(j, "actDelete");
  await j.waitForFunction(() => { const st = JSON.parse(localStorage.getItem("spotter.v1")); return st.activities.length === 1 && st.dels.length === 0; }, null, { timeout: 15000 });
  check(n("select count(*) from activities") === before, "a deleted session is removed from the account too");
  await j.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await j.waitForTimeout(1200);
  check((await state(j)).activities.length === 1, "and does not come back on the next sync");

  // ---- A plan you run with a group must not jam your sync when its group link goes away
  {
    const jb = () => state(j).then((st) => st.blocks.find((b) => b.status === "active"));
    const session = async () => { await j.goto(APP + "#today"); await j.locator('[data-act="start"], [data-act="startNext"]').first().click(); await j.locator("#lift0").waitFor(); const w = j.locator("#lift0 input[data-f=weight]").first(); await w.fill("40"); await w.blur(); await act(j, "logSet", '[data-i="0"]'); await act(j, "finishAsk"); await act(j, "finishDo"); await tap(j, "#sheet [data-close]"); };
    const synced = () => j.waitForFunction(() => { const st = JSON.parse(localStorage.getItem("spotter.v1")); return st.activities.every((x) => !x._d) && st.blocks.every((b) => !b._d && !b._err); }, null, { timeout: 15000 });
    check(!!(await jb()).group_block_id, "(setup) Jake is running the group's plan");
    { // A refusal that isn't about the group link (here: too many requests) must not unlink the plan, or hold up sessions
      const gb0 = (await jb()).group_block_id, bid = (await jb()).id, a00 = n("select count(*) from activities"), c00 = n("select count(*) from block_changes");
      await j.route("**/rest/v1/blocks*", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ code: "429", message: "Too many requests" }) }) : route.continue()));
      const had0 = (await state(j)).activities.length;
      await setState(j, (st, id) => { st.changes.push({ id: crypto.randomUUID(), block_id: id, slot_key: "legs_a.calf", from_exercise: "Standing_Calf_Raises", to_exercise: "Seated_Calf_Raise", scope: "today", reason: "preference", changed_at: new Date().toISOString(), _d: 1 }); }, bid);
      await session(); await j.waitForFunction((x) => JSON.parse(localStorage.getItem("spotter.v1")).activities.length > x, had0);
      await j.waitForFunction(() => { const st = JSON.parse(localStorage.getItem("spotter.v1")); return st.activities.every((x) => !x._d) && st.blocks.some((b) => b._err); }, null, { timeout: 15000 });
      const br = await jb();
      check(br.group_block_id === gb0 && br._d && /Too many/.test(br._err || ""), "a plan the server turns away for another reason keeps its group link and waits to retry", JSON.stringify([br.group_block_id === gb0, br._d, br._err]));
      check(n("select count(*) from activities") === a00 + 1 && n("select count(*) from block_changes") === c00, "the finished workout still reaches the server while that plan is stuck, and the plan's swaps wait with it");
      await j.unroute("**/rest/v1/blocks*"); await j.evaluate(() => window.dispatchEvent(new Event("online"))); await synced();
      check((await jb()).group_block_id === gb0 && n("select count(*) from block_changes") === c00 + 1 && n(`select count(*) from blocks where id='${bid}' and group_block_id is not null`) === 1, "once the server takes it again, the plan and its swaps go up with the group link intact");
    }
    // 1. The author removes the shared plan while Jake has an unsent session on his phone
    await j.context().setOffline(true); await session();
    await tap(k, '[data-nav="friends"]'); await act(k, "frReload"); await act(k, "grPlans"); await act(k, "gbDropAsk"); await tap(k, '#sheet [data-act="gbDropDo"]');
    await k.waitForFunction(() => /Nothing shared yet/.test(document.querySelector("#app").innerText));
    const a0 = n("select count(*) from activities");
    await j.context().setOffline(false); await j.evaluate(() => window.dispatchEvent(new Event("online"))); await synced();
    const b1 = await jb();
    check(n("select count(*) from activities") === a0 + 1 && b1.group_block_id === null && n(`select count(*) from blocks where id='${b1.id}' and group_block_id is null and position=${b1.position}`) === 1,
      "when a shared plan is removed, the people running it keep syncing: the session uploads and the plan just loses its link");
    // 2. Leaving a group while running one of its plans
    await act(k, "gbShareAsk"); await k.fill("#gbtitle", "Round two"); await act(k, "gbShareDo"); await see(k, "Round two"); await act(k, "grFeed");
    await tap(j, '[data-nav="friends"]'); await act(j, "frReload"); await act(j, "grPlans"); await see(j, "Round two"); await act(j, "gbJoin"); await tap(j, '#sheet [data-act="gbJoinDo"][data-w="1"]'); await see(j, "Up next");
    check(!!(await jb()).group_block_id, "(setup) Jake joined the new shared plan");
    await tap(j, '[data-nav="friends"]'); await act(j, "grLeaveAsk"); await tap(j, '#sheet [data-act="grLeaveDo"]');
    await j.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).blocks.every((b) => !b.group_block_id));
    const had = (await state(j)).activities.length;
    await session(); await j.waitForFunction((x) => JSON.parse(localStorage.getItem("spotter.v1")).activities.length > x, had); await j.waitForTimeout(300); await synced();
    const b2 = await jb();
    check(b2.group_block_id === null && n(`select count(*) from blocks where id='${b2.id}' and group_block_id is null and position=${b2.position}`) === 1 && n("select count(*) from activities") === a0 + 2,
      "leaving a group unlinks the plans you ran with it, and your sessions keep syncing", JSON.stringify([b2.group_block_id, b2.position, sql(`select group_block_id, position from blocks where id='${b2.id}'`), n("select count(*) from activities") - a0]));
    // Back in, for the tests that follow
    await tap(j, '[data-nav="friends"]'); await act(j, "grJoin"); await j.fill("#grcode", code); await act(j, "grJoinDo"); await see(j, "Saturday Lifters");
  }

  // Remote update, the way Tally does it
  fs.writeFileSync(path.join(app.dir, "version.json"), JSON.stringify({ version: "2099.1.1.1", note: "New things inside" }));
  await k.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await act(k, "goSettings").catch(() => {}); await tap(k, '[data-nav="today"]').catch(() => {});
  await k.goto(APP + "#prefs"); await act(k, "updateTap");
  await k.locator(".updbar").waitFor({ timeout: 8000 });
  check((await k.locator(".updbar").innerText()).includes("New things inside"), "a newer version.json shows the Update ready bar with its note");
  const box = await k.locator(".updbar").boundingBox();
  check(box.x >= 0 && box.x + box.width <= 390 && Math.abs(box.x + box.width / 2 - 195) < 2, "the update bar is centred and fully on screen", JSON.stringify(box));
  await snap(k, "update-bar");
  await k.locator(".updbar").click(); await k.waitForURL(/\?v=2099/);
  ok("tapping it reloads the app onto the new version");

  // Small phone
  const small = await phone(browser, "small", { width: 340 }); pages.push(small);
  await onboard(small, "Sam", { focus: "strength", days: 4 });
  await see(small, "Up next");
  s = await state(small);
  check(s.blocks[0].program_slug === "strength-4", "a strength goal at 4 days recommends the four-lift strength plan");
  await snap(small, "today", 340);
  await act(small, "start"); await see(small, "Barbell Squat");
  await small.locator("#lift0 input[data-f=weight]").fill("225"); await small.locator("#lift0 input[data-f=weight]").blur(); await act(small, "logSet", '[data-i="0"]');
  await snap(small, "log", 340);
  for (const [name, pg] of [["small log", small]]) {
    const wide = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!wide, `no sideways scroll at 340 wide (${name})`);
  }
  await setState(small, (st) => {
    const back = (iso) => new Date(new Date(iso).getTime() - 7 * 86400000).toISOString();
    const a0 = st.activities[0]; a0.started_at = back(a0.started_at); a0.ended_at = a0.started_at; delete a0.open; delete a0.items; delete a0.draft; delete a0.swaps;
    a0.efforts[0].reps = 6; st.blocks[0].position = 7; st.blocks[0].last_done = null;
  });
  await small.goto(APP + "#today");
  await act(small, "start"); await see(small, "Barbell Squat");
  check((await small.locator("#lift0 input[data-f=weight]").inputValue()) === "235" && (await small.locator("#lift0 input[data-f=reps]").inputValue()) === "4", "strength plan: 225 × 6 hit the top of 4–6, so the top set goes to 235 × 4");
  await act(small, "logSet", '[data-i="0"]');
  await see(small, "Back-off set");
  check((await small.locator("#lift0 input[data-f=weight]").inputValue()) === "210", "and the back-off sets come in 10 percent lighter");
  await snap(small, "log-backoff", 340);

  // ---- Plan sizes: Starter, Standard, Full
  await act(small, "finishAsk"); await act(small, "finishDo"); await tap(small, "#sheet [data-close]");
  await small.goto(APP + "#plans"); await tap(small, '[data-act="planDetail"][data-id="full-body-3"]');
  const sizeTxt = await small.locator("#sheet .sizes").first().innerText();
  check((await small.locator('#sheet .sizeopt[data-act="planSize"]').count()) === 3 && /5 lifts a day/.test(sizeTxt) && /7 lifts a day/.test(sizeTxt) && /9 lifts a day/.test(sizeTxt), "a plan shows three sizes with lifts and minutes for each", sizeTxt.replace(/\n/g, " ").slice(0, 200));
  await tap(small, '#sheet [data-act="planSize"][data-v="1"]');
  check((await small.locator("#sheet .deep").first().locator(".kv").count()) === 5, "picking a size shows that size's lifts before you start");
  await snap(small, "plan-sizes", 340);
  await tap(small, '#sheet [data-act="planStart"]');
  let sb = (await state(small)).blocks.find((b) => b.status === "active");
  check(sb.program_slug === "full-body-3" && sb.plan.size === 1 && sb.plan.sessions.every((s) => s.slots.length === 5), "starting at Starter gives the short version of the plan");
  await setState(small, (st) => { const b = st.blocks.find((x) => x.status === "active"), s = b.plan.sessions[0]; s.slots[0].exercise = "Leg_Press"; s.slots.push({ key: "full_a.mine", role: "accessory", exercise: "Barbell_Shrug", reps: { base: [10, 12], heavy: [8, 10] } }); });
  await small.goto(APP + "#plans"); await act(small, "sizeAsk"); await tap(small, '#sheet [data-act="sizeDo"][data-v="3"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  const s0 = sb.plan.sessions[0].slots;
  check(sb.plan.size === 3 && s0.length === 10 && sb.plan.sessions[1].slots.length === 9, "switching to Full adds the extra lifts", String(s0.length));
  check(s0[0].exercise === "Leg_Press" && s0[s0.length - 1].key === "full_a.mine", "changing size keeps a lift you swapped and a lift you added");
  await act(small, "sizeAsk"); await tap(small, '#sheet [data-act="sizeDo"][data-v="2"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  check(sb.plan.size === 2 && sb.plan.sessions[0].slots.length === 8 && sb.plan.sessions[2].slots.length === 7, "and switching down to Standard trims them again");
  // ---- Where you are: jump to a fresh week, or pick the week and day
  await setState(small, (st) => { const b = st.blocks.find((x) => x.status === "active"); b.position = 3; });
  await small.goto(APP + "#today"); await tap(small, '[data-act="placeAsk"]');
  await tap(small, '#sheet [data-act="placeFresh"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  const lenR = sb.plan.rotation.length, firstS = sb.plan.rotation.findIndex((e) => e.session);
  check(sb.position === lenR + firstS, "one tap starts the next week fresh from day one", String(sb.position));
  await tap(small, '[data-act="placeAsk"]'); await tap(small, '#sheet [data-act="placeWeek"][data-v="1"]');
  const lastS = sb.plan.rotation.map((e, i) => (e.session ? i : -1)).filter((i) => i >= 0).pop();
  await tap(small, `#sheet [data-act="placeDay"][data-i="${lastS}"]`); await tap(small, '#sheet [data-act="placeSave"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  check(sb.position === lastS, "or pick any week and the day that is up next", String(sb.position));
  // Week and day opened on the rest days at the end of a week picks a real day, and Save works
  await setState(small, (st) => { const b = st.blocks.find((x) => x.status === "active"); b.position = b.plan.rotation.length - 1; });
  await small.goto(APP + "#today"); await tap(small, '[data-act="placeAsk"]');
  const pickedIdx = +(await small.locator('#sheet .tp-row.picked').getAttribute("data-i"));
  await tap(small, '#sheet [data-act="placeSave"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  check(!!sb.plan.rotation[pickedIdx].session && sb.plan.rotation[sb.position % sb.plan.rotation.length].session && (await small.locator("#sheet").count()) === 0, "Week and day on the last rest day picks a training day and saves without an error", String(pickedIdx));
  // ---- Easy week: fewer sets at last time's weights, those sessions don't set targets, then a fresh start
  {
    const b1 = (await state(small)).blocks.find((b) => b.status === "active"), len = b1.plan.rotation.length, first = b1.plan.rotation.findIndex((e) => e.session);
    const ses = b1.plan.sessions.find((x) => x.key === b1.plan.rotation[first].session), slot0 = ses.slots[0], ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
    await setState(small, (st, a) => { const b = st.blocks.find((x) => x.status === "active"); b.position = a.len + a.first; b.last_done = null;
      st.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "before", block_id: b.id, week: 1, session_key: a.key, started_at: a.t, ended_at: a.t, duration_s: 60, efforts: [1, 2, 3].map((n) => ({ exercise_id: a.ex, kind: "work", seq: n, weight: 100, reps: 10 })) }); },
      { len, first, key: ses.key, ex: slot0.exercise, t: ago(3) });
    await small.goto(APP + "#plans"); await act(small, "easyAsk");
    check(/Training around pain/.test(await small.locator("#sheet").innerText()), "Easy week explains itself and what to do about a lift that hurts");
    await tap(small, '#sheet [data-act="easyWeekPick"][data-v="1"]'); await tap(small, '#sheet [data-act="easyDo"]');
    let eb = (await state(small)).blocks.find((b) => b.status === "active"), dl = eb.plan.deloads || [];
    check(dl.length === 1 && dl[0].resume.week === 1 && new Date(dl[0].to + "T12:00").getDay() === 6 && eb.position === len + first, "an easy week runs to Saturday, remembers where to pick up, and leaves your place alone", JSON.stringify(dl));
    await small.goto(APP + "#today"); await see(small, "Easy week until");
    await snap(small, "today-week-buttons", 390);
    await act(small, "editPlan"); await see(small, "Edit plan");
    check(/#editor/.test(small.url()), "Today has an Edit workouts button that opens the plan editor");
    await small.goto(APP + "#today");
    // A session logged in the easy week, lighter than before
    await setState(small, (st, a) => { const b = st.blocks.find((x) => x.status === "active");
      st.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "easy", block_id: null, week: null, session_key: null, started_at: a.t, ended_at: a.t, duration_s: 60, efforts: [1, 2].map((n) => ({ exercise_id: a.ex, kind: "work", seq: n, weight: 45, reps: 5 })) }); },
      { key: ses.key, ex: slot0.exercise, t: new Date(Date.now() - 60e3).toISOString() });
    await small.goto(APP + "#today"); await small.locator('[data-act="start"], [data-act="startNext"]').first().click(); await small.locator("#lift0").waitFor();
    const nSets = await small.locator('#lift0 input[data-f="weight"]').count(), w0 = await small.locator('#lift0 input[data-f="weight"]').first().inputValue();
    const full = slot0.sets ?? (b1.plan.roles?.[slot0.role]?.sets) ?? 3;
    check(nSets < full && nSets >= 1 && /Easy week/.test(await small.locator("#app").innerText()), "easy-week sessions have fewer sets and say to keep it easy", nSets + " of " + full);
    check(+w0 === 100, "and the weight is from your last normal session, not the easy one", w0);
    // ---- Rest: nudge one lift, the Short suggestion, and the Settings page
    await setState(small, (st) => { st.me.settings.rest = "standard"; st.me.settings.restSeen = { n: 20, short: 18 }; delete st.me.settings.restHintNo; delete st.me.settings.restLift; });
    await small.goto(APP + "#today"); await act(small, "resume"); await small.locator("#lift0").waitFor();
    await act(small, "logSet", '[data-i="0"]'); await small.locator("#restchip .num").waitFor();
    const secs = async () => { const [m, x] = (await small.locator("#restchip .num").innerText()).split(":"); return +m * 60 + +x; };
    const s0 = await secs();
    await snap(small, "rest-hint", 390);
    check(await small.locator("#restchip .resthint").isVisible(), "after many short rests that still hit the reps, the timer offers Short rest");
    await tap(small, '#restchip [data-act="restNudge"][data-v="30"]');
    const s1 = await secs(), own = (await state(small)).me.settings.restLift || {};
    check(s1 >= s0 + 25 && own[slot0.exercise] >= 60, "+30 adds time now and remembers it for that lift", s0 + " to " + s1 + " " + JSON.stringify(own));
    await tap(small, '#restchip [data-act="restShort"]');
    check((await state(small)).me.settings.rest === "short" && (await small.locator("#restchip .resthint").count()) === 0, "Use Short rest switches the setting and the offer goes away");
    await small.goto(APP + "#prefs"); await act(small, "setPage", '[data-p="rest"]');
    check((await small.locator(".resttab tr").count()) === 4 && /2:30/.test(await small.locator(".resttab").innerText()) && (await small.locator('[data-act="restLiftDrop"]').count()) === 1, "Settings shows Short, Standard and Long times for your plan, and the lift you set by hand");
    await snap(small, "rest-settings", 390);
    await tap(small, '[data-act="setRest"][data-v="long"]'); await tap(small, '[data-act="restLiftDrop"]');
    const st2 = (await state(small)).me.settings;
    check(st2.rest === "long" && !Object.keys(st2.restLift || {}).length, "you can pick a rest length and reset a lift");
    { // A chime when rest ends; none when you skip
      check((await small.locator('[data-act="setRestSound"].on').getAttribute("data-v")) === "on" && (await small.locator('[data-act="restSoundTry"]').count()) === 1, "the rest sound is on by default, with a button to hear it");
      await setState(small, (st, ids) => { st.me.settings.restLift = Object.fromEntries(ids.map((id) => [id, 30])); }, ses.slots.map((x) => x.exercise));
      await small.goto(APP + "#today"); await act(small, "resume"); await small.locator("#lift0").waitFor();
      await act(small, "logSet", '[data-i="0"]'); await small.locator("#restchip .num").waitFor(); await tap(small, '#restchip [data-act="restSkip"]'); await small.waitForTimeout(300);
      check(!(await small.evaluate(() => document.documentElement.dataset.restRang)), "skipping the rest stays quiet");
      const next = small.locator('[data-act="logSet"]').first(), wb = small.locator('.lift:not(.folded) input[data-f="weight"]').first();
      if (await wb.count() && !(await wb.inputValue())) { await wb.fill("40"); await wb.blur(); }
      await next.click(); await small.locator("#restchip .num").waitFor();
      await small.waitForFunction(() => document.documentElement.dataset.restRang === "1", null, { timeout: 40000 });
      check(await small.locator("#restchip").isHidden(), "when the rest runs out, the timer goes away and the chime plays");
      await setState(small, (st) => { delete st.me.settings.restLift; });
    }
    await setState(small, (st) => { delete st.me.settings.rest; delete st.me.settings.restSeen; delete st.me.settings.restLift; });
    await small.goto(APP + "#today"); await act(small, "cancelAsk"); await act(small, "discard");
    await act(small, "easyEnd");
    eb = (await state(small)).blocks.find((b) => b.status === "active");
    check(eb.position === first && !eb.plan.deloads.some((w) => !w.ended) && (await small.locator("text=Easy week until").count()) === 0, "ending the easy week starts the plan fresh at the week you picked", String(eb.position));
    // ---- First week back: match, don't chase; a dip isn't marked Down
    const dayAgo = (n) => { const d = new Date(Date.now() - n * 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
    await setState(small, (st, a) => { const b = st.blocks.find((x) => x.status === "active"); b.plan.deloads = [{ from: a.from, to: a.to, ended: a.today, resume: { week: 1, index: 0 } }]; delete b.plan.placed_at;
      st.activities = st.activities.filter((x) => x.title !== "easy"); const bf = st.activities.find((x) => x.title === "before"); bf.started_at = bf.ended_at = a.t; bf.week = 9; },
      { from: dayAgo(8), to: dayAgo(1), today: dayAgo(0), t: ago(10) });
    await small.goto(APP + "#today"); await see(small, "First week back");
    await small.locator('[data-act="start"], [data-act="startNext"]').first().click(); await small.locator("#lift0").waitFor();
    const bw = await small.locator('#lift0 input[data-f="weight"]').first().inputValue(), br = await small.locator('#lift0 input[data-f="reps"]').first().inputValue();
    check(+bw === 100 && +br === 10 && /First week back: match last time/.test(await small.locator("#lift0").innerText()), "the first session back asks you to match your last numbers, with nothing added", bw + " x " + br);
    const rp = small.locator('#lift0 input[data-f="reps"]').first(); await rp.fill("7"); await rp.blur();
    await act(small, "logSet", '[data-i="0"]'); await small.waitForTimeout(200);
    const be = (await state(small)).activities.find((x) => x.open).efforts[0];
    check(be.verdict === "back" && /First week back/.test(await small.locator("#lift0").innerText()) && !/Down/.test(await small.locator("#lift0").innerText()), "coming back a little down reads First week back, not Down", be.verdict);
    await small.goto(APP + "#today"); await act(small, "cancelAsk"); await act(small, "discard");
    await setState(small, (st) => { const b = st.blocks.find((x) => x.status === "active"); b.plan.deloads = []; });
    await setState(small, (st) => { st.activities = st.activities.filter((a) => a.title !== "before" && a.title !== "easy"); });
  }
  // ---- A plan built from workouts already logged, for someone mid-program
  {
    const when = (n) => new Date(Date.now() - n * 864e5).toISOString();
    await small.evaluate(({ t1, t2 }) => { const st = JSON.parse(localStorage.getItem("spotter.v1")), s = (id, w, r, n) => ({ exercise_id: id, kind: "work", seq: n, set_number: n, weight: w, reps: r }), mk = (t, ef) => ({ id: crypto.randomUUID(), domain: "strength", title: "Workout", block_id: null, week: null, session_key: null, started_at: t, ended_at: t, duration_s: 60, efforts: ef });
      st.activities = st.activities.filter((x) => x.title !== "Workout");
      st.activities.push(mk(t1, [s("Barbell_Bench_Press_-_Medium_Grip", 135, 8, 1), s("Barbell_Bench_Press_-_Medium_Grip", 135, 8, 2), s("Barbell_Bench_Press_-_Medium_Grip", 135, 6, 3), s("Pullups", null, 9, 4), s("Pullups", null, 7, 5), { exercise_id: "Pullups", kind: "skip", seq: 6 }]));
      st.activities.push(mk(t2, [s("Barbell_Squat", 185, 5, 1), s("Barbell_Squat", 185, 5, 2), s("Leg_Press", 270, 12, 3)]));
      localStorage.setItem("spotter.v1", JSON.stringify(st)); }, { t1: when(3), t2: when(2) });
    await small.goto(APP + "#plans"); await small.reload(); await small.goto(APP + "#plans"); await act(small, "fromLogsAsk");
    check((await small.locator("#logsbody .logpick.on").count()) === 2 && /off plan/.test(await small.locator("#logsbody").innerText()), "your recent off-plan workouts are offered and already picked");
    await tap(small, '#sheet [data-act="fromLogsDo"]'); await small.locator("#impname").waitFor();
    const pv = await small.locator("#sheet").innerText();
    check(/2 days a week/.test(pv) && /Upper, /.test(pv) && /Lower, /.test(pv) && /3 × 6–8/.test(pv) && /2 × 7–9/.test(pv) && /2 × 5–7/.test(pv) && /Pick again/.test(pv), "each workout becomes a day, with the sets you did and a rep range around your reps", pv.replace(/\n/g, " ").slice(0, 300));
    await small.fill("#impname", "Jay's split"); await tap(small, '#sheet [data-act="impSave"]');
    const pg = (await state(small)).programs.find((p) => p.title === "Jay's split");
    check(pg && pg.template.sessions.length === 2 && pg.template.sessions[0].slots.length === 2 && pg.template.sessions[0].slots[1].load === "bodyweight" && pg.template.weeks === 8, "and it saves as a plan of your own");
    await setState(small, (st) => { st.activities = st.activities.filter((x) => x.title !== "Workout"); st.programs = st.programs.filter((p) => p.title !== "Jay's split"); });
  }
  // ---- Day order
  const rot0 = sb.plan.rotation.map((e) => e.session || "rest");
  await setState(small, (st) => { const b = st.blocks.find((x) => x.status === "active"), len = b.plan.rotation.length, second = b.plan.rotation.filter((e) => e.session)[1].session;
    b.position = 0; b.last_done = null; st.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "done early", block_id: b.id, week: 1, session_key: second, started_at: new Date(Date.now() - 2 * 864e5).toISOString(), ended_at: new Date(Date.now() - 2 * 864e5).toISOString(), duration_s: 60, efforts: [] }); });
  await small.goto(APP + "#plans"); await act(small, "orderAsk");
  const firstSes = rot0.findIndex((x) => x !== "rest"), lastIdx = rot0.length - 1;
  for (let i = firstSes; i < lastIdx; i++) await tap(small, `#sheet [data-act="orderMove"][data-i="${i}"][data-d="1"]`);   // send the first day to the end of the week
  await snap(small, "day-order", 340);
  await tap(small, '#sheet [data-act="orderSave"]');
  sb = (await state(small)).blocks.find((b) => b.status === "active");
  const rot1 = sb.plan.rotation.map((e) => e.session || "rest"), sess0 = rot0.filter((x) => x !== "rest"), sess1 = rot1.filter((x) => x !== "rest");
  check(rot1[rot1.length - 1] === sess0[0] && sess1[0] === sess0[1] && rot1.length === rot0.length, "the days of the week can be put in a new order", rot1.join());
  check(sb.plan.rotation[sb.position % rot1.length].session === sess0[2], "after reordering, up next is the first day not yet done this week", String(sb.position));

  const errors = pages.flatMap((p) => p.errors);
  check(errors.length === 0, "no page errors on any phone", errors.join(" | "));
  {
    const kinds = String(await sql(`select coalesce(string_agg(distinct kind, ',' order by kind), '') from public.notices`)).trim();
    console.log("notice kinds:", kinds);
    check(/join/.test(kinds), "the database records a notice when someone joins your group");
    // A sauna reaches the database but does not ping friends the way a workout does.
    const before = String(await sql(`select count(*) from public.notices where kind = 'workout'`)).trim();
    const sauna = String(await sql(`with u as (select m.user_id from public.group_members m limit 1), a as (insert into public.activities (id, user_id, domain, title, started_at, ended_at, duration_s, source) select gen_random_uuid(), user_id, 'recovery', 'Sauna', now() - interval '20 min', now(), 1200, 'manual' from u returning id) select count(*) from a`)).trim();
    const after = String(await sql(`select count(*) from public.notices where kind = 'workout'`)).trim();
    check(/1$/.test(sauna) && before === after, "a sauna session saves to the database and does not send friends a workout notification", [sauna, before, after].join(" / "));
    await k.goto(APP + "#today"); await k.reload(); await k.locator(".bellbtn").waitFor();
    await k.locator(".bellbtn i").waitFor({ timeout: 8000 });
    await act(k, "inbox"); await see(k, "joined");
    check((await k.locator('#sheet [data-act="inboxGo"]').count()) >= 1, "the bell on Today lists what happened in your groups");
    await k.locator("#sheet [data-close]").last().click(); await k.waitForTimeout(600);
    const left = String(await sql(`select count(*) from public.notices n join public.profiles p on p.id = n.user_id where p.display_name = 'Kevin' and n.read_at is null`)).trim();
    check(left === "0", "opening the bell marks them read");
    const others = String(await sql(`select count(*) from public.notices n join public.profiles p on p.id = n.user_id where p.display_name = 'Jake' and exists (select 1 from public.notices x where x.id = n.id and x.title like 'Jake %')`)).trim();
    check(others === "0", "nobody is told about their own activity");
  }
  {
    await k.goto(APP + "#coach"); await act(k, "eatOpen"); await act(k, "eatProt", '[data-v="mine"]'); await k.fill("#eatprotg", "220");
    if (await k.locator("#eatm").isVisible() && !(await k.inputValue("#eatm"))) await k.fill("#eatm", "2800");
    if (!(await k.inputValue("#eatw"))) await k.fill("#eatw", "200");
    await act(k, "eatSave"); await k.locator("#sheet").waitFor({ state: "detached" });
    const sp = await state(k), last = sp.nutrition.slice().sort((x, y) => (x.effective_from < y.effective_from ? -1 : 1)).pop();
    check(last.protein_g === 220 && sp.me.settings.protein_g === 220 && (await k.getByText("your own number").count()) >= 1, "you can set your own protein number, and the app says whose number it is");
  }
  {
    await k.goto(APP + "#saved"); const n0 = (await state(k)).saved.length;
    await act(k, "savedOpen"); await act(k, "savedEdit"); await k.fill("#svtitle", "Edited title"); await act(k, "savedTag", '[data-v="Lower"]'); await act(k, "savedSave");
    let sv = (await state(k)).saved;
    check(sv.length === n0 && sv.some((l) => l.title === "Edited title" && l.tag === "Lower"), "a saved workout can be edited without making a copy");
    await k.locator("#sheet").waitFor({ state: "detached" });
    await act(k, "savedAdd"); await k.locator("#svurl").waitFor(); await k.fill("#svurl", "https://www.youtube.com/watch?v=abc123"); await k.fill("#svtitle", "Core finisher"); await act(k, "savedTag", '[data-v="Core"]'); await act(k, "savedSave");
    await k.locator("#sheet").waitFor({ state: "detached" });
    sv = (await state(k)).saved;
    check(sv.length === n0 + 1 && sv.some((l) => l.title === "Core finisher" && l.tag === "Core") && sv.some((l) => l.title === "Edited title"), "adding a link straight after editing one saves a new entry");
    await act(k, "savedShow", '[data-v="Core"]');
    check((await k.locator('[data-act="savedOpen"]').count()) === 1 && (await k.getByText("Core finisher").count()) >= 1, "saved workouts can be filtered by type once there is more than one");
    await act(k, "savedShow", '[data-v=""]');
  }
  {
    await k.goto(APP + "#today"); await act(k, "hybridSetup"); await act(k, "hybridGoal", '[data-k="faster"]'); await act(k, "hybridMode", '[data-v="row"]'); await act(k, "hybridSave");
    let hb = (await state(k)).blocks.find((x) => x.status === "active").plan.hybrid;
    check(hb.on && hb.goal === "faster" && hb.modes.includes("row") && hb.modes.includes("run"), "cardio targets can be added to a lifting plan, with a goal and your kinds of cardio");
    await see(k, "Easy minutes"); check((await k.getByText("0 / 90 min").count()) === 1, "the hybrid card shows this week's easy minutes target");
    await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logCardio"]'); await k.fill("#cmin", "30"); await act(k, "cardioZone", '[data-v="2"]'); await act(k, "cardioSave");
    await k.goto(APP + "#today"); await see(k, "Easy minutes");
    const easyTxt = await k.locator(".hyb b").first().innerText();
    check(/^(30|60) \/ 90 min$/.test(easyTxt.trim()), "logged cardio counts toward the week", easyTxt);
    // Heat and cold is its own kind of activity.
    await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logHeat"]'); await tap(k, '#sheet [data-act="heatType"][data-v="Sauna"]'); await k.fill("#hmin", "20"); await k.fill("#htemp", "180"); await tap(k, '#sheet [data-act="heatSave"]');
    const sau = (await state(k)).activities.filter((x) => x.domain === "recovery").slice(-1)[0];
    check(sau && sau.title === "Sauna" && sau.duration_s === 1200 && sau.efforts[0].kind === "hold" && sau.efforts[0].extra.temp === 180, "a sauna session can be logged with minutes and temperature", JSON.stringify(sau && sau.efforts[0]).slice(0, 160));
    await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logHeat"]');
    check((await k.inputValue("#hmin")) === "20" && (await k.inputValue("#htemp")) === "180", "the heat form remembers your last session");
    await tap(k, '#sheet [data-close]');
    // Fix a logged cardio session: from Today's Cardio row, and from Progress, History.
    await tap(k, '[data-act="actOpen"]'); await tap(k, '#sheet [data-act="actEdit"]');
    await k.fill("#aemin", "45"); await k.fill("#aedist", "4"); await tap(k, '#sheet [data-act="aeZone"][data-v="4"]'); await k.fill("#aenote", "Felt good"); await tap(k, '#sheet [data-act="actSave"]');
    // Today's Cardio row opens today's latest session by start time (another test may have seeded one later today).
    const ed = (await state(k)).activities.filter((x) => x.domain === "cardio" && !x.open && new Date(x.started_at).toDateString() === new Date().toDateString()).sort((a, b) => a.started_at.localeCompare(b.started_at)).slice(-1)[0];
    check(ed.duration_s === 2700 && ed.efforts[0].duration_s === 2700 && ed.efforts[0].hr_zone === 4 && ed.efforts[0].distance_m > 3900 && ed.note === "Felt good" && ed._d === 1, "a logged cardio session can be edited: minutes, distance, effort and note", JSON.stringify([ed.duration_s, ed.efforts[0]]).slice(0, 200));
    await k.goto(APP + "#progress"); await see(k, "History"); await tap(k, '[data-act="histKind"][data-v="cardio"]');
    const rowsN = await k.locator('[data-act="actOpen"]').count(), cardN = (await state(k)).activities.filter((x) => x.domain === "cardio" && !x.open).length;
    check(rowsN === Math.min(cardN, 15) && rowsN > 0, "History can be filtered to just cardio", rowsN + " rows, " + cardN + " sessions");
    await k.goto(APP + "#today"); await see(k, "Easy minutes");
    await act(k, "hybridSetup"); await act(k, "hybridOff");
    check((await k.getByText("Add cardio to this plan").count()) === 1, "hybrid can be turned off again");
    // Cardio: a named "Other" activity with a note, and basketball as a choice
    await tap(k, '[data-nav="add"]'); await tap(k, '#sheet [data-act="logCardio"]');
    check((await k.locator('#sheet [data-act="cardioType"][data-v="Basketball"]').count()) === 1 && !(await k.locator("#cother").isVisible()), "basketball is a cardio choice, and the name box stays hidden until Other is picked");
    await tap(k, '#sheet [data-act="cardioType"][data-v="Other"]'); await k.fill("#cother", "Pickleball"); await k.fill("#cmin", "40"); await k.fill("#cnote", "Doubles with Jake"); await act(k, "cardioSave");
    const pb = (await state(k)).activities.filter((x) => x.domain === "cardio").slice(-1)[0];
    check(pb.title === "Pickleball" && pb.note === "Doubles with Jake" && pb.efforts[0].extra.type === "Other" && pb.duration_s === 2400, "Other takes a name you type, and cardio can carry a note", JSON.stringify([pb.title, pb.note]));
    // ---- Ask Coach. The server function is stood in for here: the test checks what the app does with an answer.
    let asked = null, imported = null, coachDeny = true;
    await k.route("**/functions/v1/coach", async (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      if (body.action === "status") return route.fulfill({ json: { ok: true, allowed: !coachDeny, ready: true, left: 20, cap: 20 } });
      if (body.action === "import") { imported = body; return route.fulfill({ json: { ok: true, left: 17, routine: { title: "Garage PPL", focus: "hypertrophy", weeks: null, days: [
        { title: "Push", weekday: null, exercises: [{ name: "Flat bench", exercise: "Barbell_Bench_Press_-_Medium_Grip", sets: 4, reps: [6, 8], region: "upper", note: "pause on the chest" }, { name: "Incline DB", exercise: "Incline_Dumbbell_Press", sets: 3, reps: [10, 10], superset: "A" }, { name: "Cable pushdown", exercise: "Triceps_Pushdown", sets: null, reps: [12, 15], superset: "A" }, { name: "Not real", exercise: "Made_Up_Lift_Id", sets: 99, reps: ["x"] }] },
        { title: "Legs", exercises: [{ name: "Belt squat", exercise: null, sets: 4, reps: [8, 12], region: "lower" }, { name: "Plank", exercise: "Plank", sets: 3, reps: [45, 60], seconds: true, bodyweight: true, region: "core" }] },
        { title: "Empty day", exercises: [] }], notes: "Day 3 had no lifts written." } } }); }
      asked = body;
      const last = body.messages[body.messages.length - 1].content;
      const plan = "Here is a shoulder-friendly version.\n\n- Dumbbells are easier on the joint.\n\n```spotter-action\n" + JSON.stringify({ type: "plan_change", summary: "Shoulder-friendly Upper 2", changes: [
        { op: "swap", slot: "upper_2.bench", to: "Dumbbell_Bench_Press", why: "easier on the shoulder" }, { op: "swap", slot: "upper_2.row", to: "Not_A_Real_Lift" }, { op: "remove", slot: "upper_2.finisher" },
        { op: "add", session: "upper_2", exercise: "Reverse_Flyes", sets: 3, reps: [12, 15] }, { op: "sets", slot: "upper_2.fly", sets: 2 }, { op: "reps", slot: "upper_2.curl", reps: [12, 15] }, { op: "nuke", slot: "upper_2.curl" }] }) + "\n```";
      const eat = "A day with no fish.\n\n```spotter-action\n" + JSON.stringify({ type: "eat_day", title: "No-fish day", items: [{ slot: "Breakfast", name: "Greek yogurt bowl", portion: "1.5 cups yogurt, berries", kcal: 390, protein: 38 }, { slot: "Lunch", name: "Chicken and rice", portion: "6 oz chicken, 1 cup rice", kcal: 555, protein: 58 }, { slot: "Dinner", name: "Steak and potato", portion: "6 oz sirloin, 200 g potato", kcal: 560, protein: 53 }] }) + "\n```";
      const easy = "Make it an easy week.\n\n```spotter-action\n" + JSON.stringify({ type: "plan_change", summary: "Easy week, fresh start Sunday", changes: [
        { op: "easy_week", until: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), resume_week: 1 }, { op: "no_go", exercise: "Barbell_Curl", reason: "bicep pain" }, { op: "place", week: 1, session: "upper_1" }, { op: "easy_week", until: "2001-01-01" }, { op: "place", week: 2.5, session: "upper_1" }, { op: "easy_week", until: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), resume_week: 1.5 }] }) + "\n```";
      if (/deload/i.test(last)) return route.fulfill({ json: { ok: true, left: 18, text: easy } });
      const newDay = "Here is a light day.\n\n```spotter-action\n" + JSON.stringify({ type: "plan_change", summary: "Cardio and abs day", changes: [
        { op: "add_day", title: "Cardio and abs", note: "Easy pace. You should be able to talk.", weekday: "sun", exercises: [{ exercise: "Walking_Treadmill", sets: 1, reps: [300, 300], seconds: true }, { exercise: "Dead_Bug", sets: 3, reps: [8, 12] }, { exercise: "Plank", sets: 3, reps: [30, 45] }] },
        { op: "add_day", title: "Bad day", exercises: [{ exercise: "Not_A_Lift" }] }, { op: "rename_day", session: "upper_1", title: "Upper one" }, { op: "role", slot: "upper_1.curl", role: "primary" },
        { op: "move", slot: "upper_1.curl", position: 1 }, { op: "move", slot: "upper_1.curl", position: 99 }, { op: "rest_time", mode: "short" }, { op: "remove_day", session: "nope" }] }) + "\n```";
      if (/take out/i.test(last)) { const key = (body.context.plan.sessions.find((x) => x.title === "Cardio and abs") || {}).key;
        return route.fulfill({ json: { ok: true, left: 16, text: "Done.\n\n```spotter-action\n" + JSON.stringify({ type: "plan_change", summary: "Back to a rest day", changes: [{ op: "remove_day", session: key }] }) + "\n```" } }); }
      if (/cardio/i.test(last)) return route.fulfill({ json: { ok: true, left: 17, text: newDay } });
      return route.fulfill({ json: { ok: true, left: 19, text: /eating/i.test(last) ? eat : /sore/i.test(last) ? plan : "Your bench is moving. **Keep going.**" } });
    });
    // Oura sleep that is down, plus two rough sessions: the app itself calls for an easy week, citing sleep.
    await setState(k, (st) => {
      const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      for (let n = 0; n < 35; n++) st.health.push({ day: day(n), source: "oura", sleep_minutes: n < 7 ? 300 : 480, readiness: 60, resting_hr: 55, pushed: 1 });
      for (const r of [1, 2]) st.activities.push({ id: crypto.randomUUID(), domain: "cardio", title: "Rough run " + r, started_at: new Date(Date.now() - r * 36e5).toISOString(), ended_at: new Date(Date.now() - r * 36e5).toISOString(), duration_s: 600, efforts: [], checkin: { rating: 1, note: null } });
    });
    await k.goto(APP + "#coach"); await see(k, "Take an easy week");
    check(/sleep is down/i.test(await k.locator("#app").innerText()), "test setup: the Coach page cites Oura sleep in its easy-week advice");
    // Someone who opens Coach before joining a group isn't locked out once they join
    await act(k, "goAsk"); await see(k, "Ask Coach is for members of the group");
    coachDeny = false; await act(k, "askRecheck"); await see(k, "Try one");
    ok("Coach opens as soon as you are in a group, without restarting the app");
    await k.fill("#askbox", "How is my bench?"); await act(k, "askSend"); await see(k, "Your bench is moving");
    check(asked.context.plan.sessions.length === 5 && asked.context.recent.length > 0 && !asked.context.library && asked.context.me.units, "a question sends Coach the plan and recent sessions, and no exercise library when it is not needed");
    const ctxTxt = JSON.stringify(asked.context);
    check(!/sleep|readiness|resting|oura/i.test(ctxTxt), "nothing from Oura reaches Coach, not even the sleep reason behind an easy week", (ctxTxt.match(/.{0,60}(sleep|readiness|resting|recovery|oura).{0,60}/i) || [""])[0]);
    { // The Body screen's numbers stay on the phone and in your private rows: Coach gets none of them.
      const mine = await state(k);
      check(mine.me.settings.body_fit === true && mine.body.some((x) => x.kind === "waist") && mine.me.height_cm > 0 && !/body_fit|bodyscan|waist|height|shoulders|hips/i.test(ctxTxt.replace(/"group":"[^"]*"/g, "")), "nothing from the Body screen reaches Coach: no measurements, no height, no scan", (ctxTxt.match(/.{0,60}(body_fit|bodyscan|waist|height|shoulders|hips).{0,60}/i) || [""])[0]);
    }
    check((await k.locator(".aska b").first().innerText()) === "Keep going." && /19 questions left/.test(await k.locator(".top").innerText()), "the answer shows with its formatting and the questions left today");
    await k.fill("#askbox", "My shoulder is sore. Rework Upper 2."); await act(k, "askSend"); await see(k, "Proposed change");
    check(Object.keys(asked.context.library || {}).length > 5 && !JSON.stringify(asked.context.library).includes("Not_A_Real"), "a request to change the plan also sends the lifts that fit your gear");
    const cardTxt = await k.locator(".askcard").innerText();
    check(/not a lift in the library/.test(cardTxt) && /Apply 5 changes/.test(cardTxt) && !/spotter-action/.test(await k.locator(".askthread").innerText()), "the proposal shows as a card, with changes that cannot be made marked and left out", cardTxt.replace(/\n/g, " ").slice(0, 240));
    const before = (await state(k)).blocks.find((b) => b.status === "active").plan.sessions.find((x) => x.key === "upper_2").slots.map((x) => x.exercise).join();
    check(before.includes("Barbell_Bench_Press"), "nothing in the plan changes until Apply is tapped");
    await snap(k, "ask", 390);
    await tap(k, '[data-act="askApply"]');
    const u2 = (await state(k)).blocks.find((b) => b.status === "active").plan.sessions.find((x) => x.key === "upper_2").slots;
    check(u2.find((x) => x.key === "upper_2.bench").exercise === "Dumbbell_Bench_Press" && !u2.some((x) => x.key === "upper_2.finisher") && u2.some((x) => x.exercise === "Reverse_Flyes" && x.sets === 3) && u2.find((x) => x.key === "upper_2.fly").sets === 2 && u2.find((x) => x.key === "upper_2.curl").reps.base.join() === "12,15" && u2.find((x) => x.key === "upper_2.row").exercise !== "Not_A_Real_Lift",
      "Apply makes the swap, the removal, the added lift, and the set and rep changes, and skips the invalid one", u2.map((x) => x.exercise).join());
    check((await k.locator('[data-act="askApply"]').count()) === 0 && /Applied 5 changes/.test(await k.locator(".askcard").innerText()), "an applied proposal cannot be applied twice");
    await k.fill("#askbox", "Write me a day of eating with no fish."); await act(k, "askSend"); await see(k, "A day of eating");
    await tap(k, '[data-act="askApply"]');
    await k.goto(APP + "#eat"); await see(k, "Your day from Coach");
    check((await state(k)).me.settings.eat.custom.items.length === 3 && (await k.getByText("No-fish day").count()) >= 1, "a day of eating from Coach is saved and shows on the eating page");
    await k.goto(APP + "#ask"); await k.locator("#askbox").waitFor(); await k.fill("#askbox", "My bicep hurts, deload this week and restart Sunday."); await act(k, "askSend"); await see(k, "Easy week, fresh start");
    const ecard = await k.locator(".askcard").last().innerText();
    check(/Easy week until/.test(ecard) && /no-go/.test(ecard) && /within the next two weeks/.test(ecard) && (ecard.match(/not a week in this plan/g) || []).length === 2 && /Apply 3 changes/.test(ecard), "Coach can propose an easy week, a no-go lift and a new place, and a bad date is caught", ecard.replace(/\n/g, " ").slice(0, 300));
    await k.locator('[data-act="askApply"]').last().click(); await k.waitForTimeout(300);
    const ks = await state(k), kb = ks.blocks.find((b) => b.status === "active");
    check((kb.plan.deloads || []).some((w) => !w.ended && w.resume.week === 1) && ks.me.no_go.some((n) => n.exercise_id === "Barbell_Curl" && /bicep/.test(n.reason)) && kb.position === kb.plan.rotation.findIndex((e) => e.session === "upper_1"),
      Number.isInteger(kb.position) && kb.plan.deloads.every((w) => Number.isInteger(w.resume.week)) && "Apply starts the easy week, adds the lift to the no-go list, and moves your place; half weeks from Coach are refused", JSON.stringify([kb.plan.deloads, kb.position]));
    await k.goto(APP + "#ask"); await k.fill("#askbox", "deload again"); await act(k, "askSend"); await k.waitForTimeout(500);
    check(/already running/.test(await k.locator(".askcard").last().innerText()) && JSON.stringify(asked.context).includes('"easyWeek"'), "Coach knows an easy week is running, and a second one is refused");
    await k.goto(APP + "#today"); await act(k, "easyEnd");
    await setState(k, (st) => { st.me.no_go = st.me.no_go.filter((n) => n.exercise_id !== "Barbell_Curl"); });
    { // Coach can build a whole new day on a rest day, and rearrange what's there
      const b0 = (await state(k)).blocks.find((b) => b.status === "active"), rot0 = b0.plan.rotation.map((e) => e.session || "rest"), nS = b0.plan.sessions.length;
      await k.goto(APP + "#ask"); await k.locator("#askbox").waitFor(); await k.fill("#askbox", "Build me a light cardio beginner ab workout in place of one of my rest days"); await act(k, "askSend"); await see(k, "Cardio and abs day");
      const card = await k.locator(".askcard").last().innerText();
      check(/New day on Sunday, in place of a rest day: Cardio and abs/.test(card) && /not in the library/.test(card) && /not a spot in that day/.test(card) && /that day is not in your plan/.test(card) && /Apply 5 changes/.test(card), "Coach can propose a new day on a rest day, and bad parts are refused", card.replace(/\n/g, " ").slice(0, 400));
      check(Array.isArray(asked.context.plan.weekLayout) && asked.context.plan.weekLayout.some((x) => /rest/.test(x)) && asked.context.cardio.includes("Walking_Treadmill") && !JSON.stringify(asked.context).match(/readiness|sleep_score|hrv/i), "Coach is told which days are rest days and which cardio it can use, and still no wearable data");
      await k.locator('[data-act="askApply"]').last().click(); await k.waitForTimeout(300);
      const s1 = await state(k), b1 = s1.blocks.find((b) => b.status === "active"), nd = b1.plan.sessions.find((x) => x.title === "Cardio and abs"), ri = b1.plan.rotation.findIndex((e) => e.session === (nd && nd.key));
      check(nd && b1.plan.sessions.length === nS + 1 && ri >= 0 && rot0[ri] === "rest" && b1.plan.rotation.length === rot0.length && b1.plan.rotation[ri].suggested_weekday === "sun" && b1.position === b0.position && b1.plan.days_per_week === rot0.filter((x) => x !== "rest").length + 1,
        "Apply puts the new day where a rest day was and leaves your place alone", JSON.stringify(b1.plan.rotation.map((e) => e.session || "rest")));
      check(nd.slots.length === 3 && nd.slots[0].measure === "seconds" && nd.slots[0].reps.base[0] === 300 && nd.slots[0].sets === 1 && nd.slots[0].load === "bodyweight" && nd.slots[2].measure === "seconds" && /talk/.test(nd.subtitle), "timed cardio and holds are counted in seconds");
      const u1 = b1.plan.sessions.find((x) => x.key === "upper_1");
      check(u1.title === "Upper one" && u1.slots[0].key === "upper_1.curl" && u1.slots[0].role === "primary" && s1.me.settings.rest === "short", "Coach can also rename a day, reorder a lift, change its role and set the rest timer");
      // The new day runs like any other
      await setState(k, (st, i) => { const b = st.blocks.find((x) => x.status === "active"); b._p = b.position; b.position = Math.floor(b.position / b.plan.rotation.length) * b.plan.rotation.length + i; }, ri);
      await k.goto(APP + "#today"); await see(k, "Cardio and abs"); await k.locator('[data-act="start"], [data-act="startNext"]').first().click(); await k.locator("#lift0").waitFor();
      check(/1 × 300–300 sec/.test(await k.locator("#lift0").innerText()) && (await k.locator('#lift0 input[data-f="weight"]').count()) === 0, "and the walk shows as one timed set with no weight box", (await k.locator("#lift0").innerText()).slice(0, 80));
      await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
      // Removing it turns the day back into a rest day
      await k.goto(APP + "#ask"); await k.locator("#askbox").waitFor(); await k.fill("#askbox", "take out that extra day"); await act(k, "askSend"); await see(k, "Back to a rest day");
      await k.locator('[data-act="askApply"]').last().click(); await k.waitForTimeout(300);
      const b2 = (await state(k)).blocks.find((b) => b.status === "active");
      check(b2.plan.sessions.length === nS && b2.plan.rotation[ri].rest === true && b2.plan.rotation[ri].suggested_weekday === "sun" && b2.plan.rotation.map((e) => e.session || "rest").join() === rot0.join(), "Coach can remove a day, which becomes a rest day again");
      await setState(k, (st, key) => { st.x = null; const b = st.blocks.find((x) => x.status === "active"); b.position = b._p; delete b._p; st.me.settings.rest = "standard"; const u = b.plan.sessions.find((x) => x.key === "upper_1"); u.title = "Upper 1"; }, nd.key);
    }
    // The chat belongs to the account: another account on this phone starts with an empty thread.
    await setState(k, (st) => { st.owner_real = st.owner; st.owner = "00000000-0000-0000-0000-000000000abc"; });
    await k.goto(APP + "#ask"); await see(k, "Try one");
    check((await k.locator(".askq").count()) === 0, "after switching accounts, Ask Coach shows an empty thread, not the last person's");
    await setState(k, (st) => { st.owner = st.owner_real; delete st.owner_real; });
    await k.goto(APP + "#ask"); await k.locator(".askq").first().waitFor();
    check((await k.locator(".askq").count()) >= 3, "and switching back brings your own thread back");
    // ---- Import a routine from a photo and pasted text
    {
      const before = (await state(k)).blocks.find((x) => x.status === "active").id;
      await k.goto(APP + "#plans"); await act(k, "importAsk");
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
      await k.setInputFiles("#impfile", [{ name: "routine.png", mimeType: "image/png", buffer: png }, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Legs: belt squat 4x8-12") }, { name: "bad.zip", mimeType: "application/zip", buffer: Buffer.from("zz") }]);
      await k.locator(".impfile").first().waitFor();
      check((await k.locator(".impfile").count()) === 1 && /belt squat/.test(await k.locator("#imptext").inputValue()), "a photo is attached, a text file lands in the box, and other files are turned away");
      await tap(k, '#sheet [data-act="impRead"]'); await k.locator("#impname").waitFor();
      check(imported.files.length === 1 && imported.files[0].media === "image/jpeg" && imported.files[0].data.length > 100 && /belt squat/.test(imported.text) && Object.keys(imported.library).length > 5 && !JSON.stringify(imported).includes("readiness"), "the photo, the text and the lift library go to Coach, and nothing else about you");
      const pv = await k.locator("#sheet").innerText();
      check(/2 days a week/.test(pv) && /2 lifts new to Spotter/.test(pv) && /Belt squat/.test(pv) && /4 × 6–8/.test(pv) && /45–60 sec/.test(pv) && !/Empty day/.test(pv) && /10 × 8–12/.test(pv) && /Day 3 had no lifts/.test(pv), "the routine is shown before anything is saved, with empty days dropped and wild numbers reined in", pv.replace(/\n/g, " ").slice(0, 300));
      await snap(k, "import-preview", 390);
      check((await state(k)).programs.every((p) => p.title !== "Garage PPL"), "nothing is saved until you choose");
      await tap(k, '#sheet [data-act="impStart"]'); await see(k, "Up next");
      const st = await state(k), nb = st.blocks.find((x) => x.status === "active"), pl = nb.plan, own = st.exercises.find((e) => e.name === "Belt squat");
      const push = pl.sessions[0], legs = pl.sessions[1];
      check(nb.title === "Garage PPL" && pl.weeks === 8 && pl.sessions[0].slots[2].sets === 3 && pl.days_per_week === 2 && pl.rotation.length === 7 && pl.rotation.filter((r) => r.session).length === 2 && st.programs.some((p) => p.title === "Garage PPL"), "Start builds a plan from it and saves it as yours; a routine with no stated length runs 8 weeks, and missing sets become 3", JSON.stringify(pl.rotation.map((r) => r.session || "-")));
      check(push.slots.length === 4 && !/Made_Up/.test(push.slots[3].exercise) && push.slots[0].sets === 4 && push.slots[0].reps.base[0] === 6 && push.slots[0].note === "pause on the chest" && push.slots[1].superset === "A" && push.slots[2].superset === "A" && push.slots[0].increment === 5, "sets, reps, notes and supersets carry over");
      check(own && own.region === "lower" && legs.slots[0].exercise === own.id && legs.slots[0].increment && legs.slots[1].measure === "seconds" && legs.slots[1].load === "bodyweight", "a lift Spotter doesn't know becomes your own lift, and a timed hold stays timed");
      await act(k, "start"); await k.locator("#lift0").waitFor();
      check(/pause on the chest/.test(await k.locator("#lift0").innerText()) && (await k.locator('#lift0 input[data-f="weight"]').count()) >= 1, "the imported plan runs like any other, with your note on the lift");
      await k.goto(APP + "#today"); await act(k, "cancelAsk"); await act(k, "discard");
      await setState(k, (s2, id) => { s2.blocks.forEach((x) => { x.status = x.id === id ? "active" : x.status === "active" ? "done" : x.status; x._d = 1; }); }, before);
    }
    await k.unroute("**/functions/v1/coach"); await k.goto(APP + "#today");
    // One session the server refuses does not hold up the rest of the backup.
    await setState(k, (st) => {
      const t = new Date(Date.now() - 3 * 36e5).toISOString();
      st.activities.push({ id: "11111111-1111-4111-8111-111111111111", domain: "cardio", title: "Refused row", started_at: t, ended_at: t, duration_s: 600, efforts: [], _d: 1 });
      st.activities.push({ id: "22222222-2222-4222-8222-222222222222", domain: "cardio", title: "Good row after it", started_at: t, ended_at: t, duration_s: 900, efforts: [], _d: 1 });
      st.body.push({ kind: "waist", value: 33, unit: "in", measured_on: new Date().toISOString().slice(0, 10), _d: 1 });
    });
    await k.route("**/rest/v1/activities?**", async (route) => {
      const body = route.request().method() === "POST" ? JSON.parse(route.request().postData() || "[]") : [];
      if (body[0] && body[0].title === "Refused row") return route.fulfill({ status: 400, json: { message: "new row violates check constraint" } });
      return route.continue();
    });
    await k.goto(APP + "#prefs"); await act(k, "syncTap"); await k.waitForTimeout(1500);
    const goodUp = String(await sql(`select count(*) from public.activities where id = '22222222-2222-4222-8222-222222222222'`)).trim();
    const waistUp = String(await sql(`select count(*) from public.body_metrics m join public.profiles p on p.id = m.user_id where p.display_name = 'Kevin' and m.kind = 'waist'`)).trim();
    const refused = (await state(k)).activities.find((a) => a.title === "Refused row");
    check(goodUp === "1" && waistUp === "1", "sessions and body numbers after a refused row still reach the server", goodUp + " / " + waistUp);
    check(refused && refused._d === 1 && /check constraint/.test(refused._err || "") && /1 session could not sync/.test(await k.locator("#app").innerText()), "the refused session stays on the phone, unsent, and Settings says so");
    await k.unroute("**/rest/v1/activities?**");
    await setState(k, (st) => { st.activities = st.activities.filter((a) => a.title !== "Refused row"); });
    { // An edit made while that session is uploading is not lost: it goes up on the next sync and stays on the phone
      const target = (await state(k)).activities.find((a) => !a.open && a.pushed && a.domain === "strength" && !a._d);
      let release, held = new Promise((r) => { release = r; }), started, seen = new Promise((r) => { started = r; });
      await k.route("**/rest/v1/activities?**", async (route) => {
        const body = route.request().method() === "POST" ? JSON.parse(route.request().postData() || "[]") : [];
        if (body[0] && body[0].id === target.id && body[0].note === "Note one") { started(); await held; }
        return route.continue();
      });
      const editNote = async (text) => {
        await k.goto(APP + "#progress"); await tap(k, `[data-act="actOpen"][data-id="${target.id}"]`); await act(k, "actEdit");
        await k.fill("#aenote", text); await act(k, "actSave");
      };
      await editNote("Note one");
      await k.goto(APP + "#prefs"); await act(k, "syncTap");
      await seen;                                    // the upload with "Note one" is in flight
      await editNote("Note two");
      release();
      let up = "";
      for (let i = 0; i < 20 && up !== "Note two"; i++) { await k.waitForTimeout(500); up = String(await sql(`select coalesce(note, '') from public.activities where id = '${target.id}'`)).trim(); }
      await k.unroute("**/rest/v1/activities?**");
      await k.goto(APP + "#prefs"); await act(k, "syncTap"); await k.waitForTimeout(1500);
      const mine = (await state(k)).activities.find((a) => a.id === target.id);
      up = String(await sql(`select coalesce(note, '') from public.activities where id = '${target.id}'`)).trim();
      check(up === "Note two" && mine.note === "Note two" && !mine._d, "an edit made while that session was uploading reaches the server and stays on the phone", JSON.stringify([up, mine.note, mine._d]));
    }
    await k.goto(APP + "#today");
    // ---- Profile picture
    await k.goto(APP + "#prefs"); await tap(k, '[data-act="setPage"][data-p="profile"]');
    await k.locator("#setphoto").waitFor({ state: "attached" });
    check((await k.locator(".photorow .face.ini").count()) === 1, "with no photo, the profile shows your initials");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP8z8Dwn4EIwESMolGFAEUyAw2Zb1xJAAAAAElFTkSuQmCC", "base64");
    await k.setInputFiles("#setphoto", { name: "me.png", mimeType: "image/png", buffer: png });
    await k.locator("#cropstage").waitFor();
    check((await k.locator(".photorow img.face").count()) === 0, "picking a photo opens the crop step and saves nothing yet");
    await k.evaluate(() => { const z = document.getElementById("cropzoom"); z.value = "2"; z.dispatchEvent(new Event("input")); });
    const box = await k.locator("#cropstage").boundingBox();
    await k.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await k.mouse.down(); await k.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40, { steps: 4 }); await k.mouse.up();
    const tf = await k.locator("#cropimg").evaluate((el) => [el.style.transform, parseFloat(el.style.width)]);
    check(/translate\(-\d/.test(tf[0]) && Math.abs(tf[1] - box.width * 2) < 2, "the photo can be zoomed and dragged inside the circle", tf.join(" "));
    await snap(k, "photo-crop", 390);
    await tap(k, '#sheet [data-act="cropSave"]');
    await k.locator(".photorow img.face").waitFor();
    const av = (await state(k)).me.avatar;
    check(/^data:image\/jpeg;base64,/.test(av) && av.length < 60000, "a photo is shrunk and saved as your profile picture", String(av).slice(0, 40));
    let dbAv = "";
    for (let i = 0; i < 20 && !/jpeg/.test(dbAv); i++) { await k.waitForTimeout(400); dbAv = String(await sql(`select coalesce(left(avatar, 22), '') from public.profiles where display_name = 'Kevin'`)).trim(); }
    check(/^data:image\/jpeg/.test(dbAv), "the picture syncs to your account", dbAv);
    await act(k, "goSettings");
    await k.goto(APP + "#friends"); await k.locator(".faces").waitFor();
    check((await k.locator(".faces img.face").count()) === 1 && (await k.locator(".faces .face").count()) >= 2, "the group shows your picture and initials for members without one");
    await snap(k, "friends-faces", 390);
    await k.goto(APP + "#today");
  }
  // ============================================================ two accounts, one phone
  {
    const codeFor = async (email) => (await (await fetch(`http://127.0.0.1:54321/__test/code?email=${encodeURIComponent(email)}`)).json()).code;
    const swap = async (email) => {
      await k.goto(APP + "#prefs"); await act(k, "signOutAsk"); await act(k, "signOutDo"); await act(k, "signIn");
      await k.fill("#sgemail", email); await act(k, "signSend"); await k.locator("#sgcode").waitFor();
      await k.fill("#sgcode", await codeFor(email)); await act(k, "signVerify"); await see(k, "A different account");
    };
    const mine = (await state(k)).activities.length;
    await swap("burner@example.test");
    check((await state(k)).activities.length === mine && mine > 0, "signing in as someone else leaves the phone's data alone until you choose");
    await act(k, "switchYes"); await k.locator("#obname").waitFor();
    check((await state(k)).activities.length === 0, "switching opens the second account on a clean slate");
    await onboard(k, "Burner");
    await k.waitForTimeout(2500); const rows = await sql(`select count(*) from public.activities a join public.profiles p on p.id = a.user_id where p.display_name = 'Burner'`), made0 = await sql(`select count(*) from public.profiles where display_name = 'Burner'`);
    check(String(rows).trim() === "0" && String(made0).trim() === "1", "none of the first account's training reaches the second account");
    await swap("kevin@example.test"); await act(k, "switchYes"); await k.locator("#sheet").waitFor({ state: "detached", timeout: 10000 });
    const back = await state(k);
    check(back.activities.length === mine && back.me.display_name !== "Burner", "switching back brings the first account's data back, nothing lost");
  }
  {
    const n = await phone(browser, "fresh"); await n.goto(APP);
    check((await n.locator("#obname").count()) === 0 && (await n.getByText("Continue with email").count()) === 1, "a new person is asked for their email before anything else");
    await act(n, "signIn"); await signIn(n, "fresh@example.test"); await n.locator("#obname").waitFor();
    await onboard(n, "Fresh"); await n.waitForTimeout(3500);
    const made = await sql(`select count(*) from public.profiles where display_name = 'Fresh'`);
    check(String(made).trim() === "1" && (await n.getByText("Not backed up yet").count()) === 0, "signing in first creates the account, then setup carries on");
  }
} catch (e) {
  failed = e;
  for (const [i, p] of pages.entries()) { try { await p.screenshot({ path: `/tmp/spotter-fail-${i}.png` }); } catch (x) { /* page gone */ } }
  console.log(String(e.message || e).split("\n").slice(0, 6).join("\n"));
  console.log("page errors:", pages.flatMap((p) => p.errors).join(" | ") || "none");
} finally {
  await browser.close(); app.close();
  execFileSync("bash", [path.join(ROOT, "tests/e2e/stack.sh"), "stop", work]);
}
console.log("---");
console.log(`passed: ${count()}   failed: ${failed ? 1 : 0}`);
process.exit(failed ? 1 : 0);
