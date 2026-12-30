// Coach looks up a lift and adds it for everyone. This runs the real coach function (in Deno) against the real
// database rules, with a stand-in for Claude's API that answers the way the web search tool does. Two people: the one
// who adds a lift, and a friend whose phone should then have it.
//   DENO=/path/to/deno node tests/e2e/lift.mjs      (npm i deno puts one in node_modules/.bin)
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { chromium, serveApp, phone, act, see, state, onboard, signIn, shot, check, count, sql, fs, path, ROOT, APP } from "./lib.mjs";

const DENO = process.env.DENO || "/home/claude/vendor-data/deno/node_modules/.bin/deno";
const PGRST = process.env.POSTGREST || "/home/claude/vendor-data/postgrest/postgrest", SHOTS = process.env.SHOTS || "";
if (!fs.existsSync(DENO)) { console.log("No Deno here, so the coach function cannot be run. Set DENO=/path/to/deno."); process.exit(1); }
process.env.COACH_PORT = "54341";
const snap = async (p, n) => { if (SHOTS) await shot(p, n, SHOTS); };
const n = (q) => +sql(q);

// ---- Claude's side
const asked = [];
const page = (url, title) => ({ type: "web_search_result", url, title, encrypted_content: "x", page_age: null });
const found = (...r) => [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "q" } }, { type: "web_search_tool_result", tool_use_id: "s1", content: r }];
const block = (o) => [{ type: "text", text: "Here it is.\n```json\n" + JSON.stringify(o) + "\n```" }];
const BELT = { name: "Belt Squat", aliases: ["Hip Belt Squat", "Belt Squat Machine"], same_as: null, equipment: "machine", primary: ["quadriceps", "made up muscle"], secondary: ["glutes", "adductors", "quadriceps"], region: "lower", mechanic: "compound", load_type: "external", measure: "reps", unilateral: false,
  steps: ["Clip the belt around your hips and stand on the platform with your feet shoulder width.", "Take the weight off the stops and stand tall.", "Sit down between your knees until your thighs are level.", "<img src=x onerror=alert(1)>Push the floor away to stand. See https://spam.example/buy"], tips: ["Keep the belt on your hips, not your waist.", "It spares your lower back, so it suits a day after deadlifts."],
  sources: ["https://lifts.example/belt-squat", "https://invented.example/never-returned"], unsure: null };
let hold = null;
const api = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", async () => {
    const b = JSON.parse(raw), q = typeof b.messages[0].content === "string" ? b.messages[0].content : "", turns = b.messages.length; asked.push(b);
    const send = (status, o) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    const say = (content, stop = "end_turn") => send(200, { content, stop_reason: stop });
    if (hold) await hold;
    if (/belt squat/i.test(q)) return turns === 1 ? say(found(page("https://lifts.example/belt-squat", "Belt squat guide")), "pause_turn") : say(block(BELT));
    if (/zorp/i.test(q)) return say([...found(), ...block({ error: "No exercise by that name turned up. Check the spelling." })]);
    if (/ghost/i.test(q)) return say([...found(page("https://lifts.example/other", "Other")), ...block({ ...BELT, name: "Ghost Press", sources: ["https://invented.example/a"] })]);
    if (/switched off/i.test(q)) return send(400, { type: "error", error: { type: "invalid_request_error", message: "Web search is not enabled for this organization." } });
    if (/handle cable curl/i.test(q)) return say([...found(page("https://lifts.example/cable-curl", "Cable curl")), ...block({ ...BELT, name: "Cable Curl", aliases: [], same_as: "Standing_Biceps_Cable_Curl", equipment: "cable", primary: ["biceps"], secondary: ["forearms"], region: "upper", mechanic: "isolation", steps: ["Stand facing a low cable.", "Curl the handle up.", "Lower it slowly."], sources: ["https://lifts.example/cable-curl"] })]);
    if (/landmine rdl/i.test(q)) return say([...found(page("https://lifts.example/landmine", "Landmine RDL")), ...block({ ...BELT, name: "Single-Leg Landmine Romanian Deadlift", aliases: ["Landmine RDL"], equipment: "barbell", primary: ["hamstrings"], secondary: ["glutes"], unilateral: true, load_type: "bodyweight", steps: ["Hold the end of the bar.", "Hinge on one leg.", "Stand up."], sources: ["https://lifts.example/landmine"], unsure: "Some people hold the bar in the other hand." })]);
    say(block({ error: "unexpected in this test" }));
  });
});
await new Promise((ok) => api.listen(54342, "127.0.0.1", ok));

const work = execFileSync("bash", [path.join(ROOT, "tests/e2e/stack.sh"), "start", PGRST], { encoding: "utf8" }).trim().split("\n").pop();
const app = await serveApp(), browser = await chromium.launch();
const idOf = (email) => sql(`select id from auth.users where email = '${email}'`);
let fn = null, log = "", failed = false;
try {
  const k = await phone(browser, "kevin"), j = await phone(browser, "jake");
  for (const p of [k, j]) p.on("response", async (r) => { if (process.env.DEBUG && r.url().includes("/coach") && r.request().method() === "POST") console.log("  coach:", r.status(), (await r.text().catch(() => "")).slice(0, 300)); });
  for (const [p, name, email] of [[k, "Kevin", "kevin@example.test"], [j, "Jake", "jake@example.test"]]) {
    await onboard(p, name, { plan: "block-2-hypertrophy-strength-lean", size: 3 });
    await p.goto(APP + "#friends"); await act(p, "signIn");
    await signIn(p, email); await p.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).sync.at > 0, null, { timeout: 15000 });
  }
  const K = idOf("kevin@example.test"), J = idOf("jake@example.test");
  fn = spawn(DENO, ["run", "-A", "--no-check", "--node-modules-dir=none", "--no-lock", path.join(ROOT, "supabase/functions/coach/index.ts")], { env: { ...process.env, DENO_SERVE_ADDRESS: "tcp:127.0.0.1:54341", SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_ANON_KEY: "x", SUPABASE_DB_URL: "postgres://postgres@127.0.0.1:54329/postgres", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: "http://127.0.0.1:54342", SPOTTER_OWNER_ID: K, SPOTTER_DAILY_CAP: "8", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" } });
  fn.stderr.on("data", (d) => (log += d)); fn.stdout.on("data", (d) => (log += d));
  for (let i = 0; i < 150; i++) { if (await fetch("http://127.0.0.1:54341", { method: "OPTIONS" }).then((r) => r.ok).catch(() => false)) break; await new Promise((r) => setTimeout(r, 400)); }
  // Open the lift list from inside a session, starting one if none is open.
  const picker = async (p) => {
    if (await p.evaluate(() => JSON.parse(localStorage.getItem("spotter.v1")).activities.some((a) => a.open))) { await p.goto("about:blank"); await p.goto(APP + "#log"); }
    else { await p.goto(APP + "#today"); await p.locator('[data-act="start"], [data-act="startNext"]').first().click(); }
    await p.locator('[data-act="addExercise"]').first().waitFor(); await act(p, "addExercise"); await p.locator("#exq").waitFor();
  };

  // ---- The lift that started this: already in the library, with nothing behind it
  await picker(j); await j.fill("#exq", "pendulum");
  check((await j.locator('#exlist [data-act="pickInfo"][data-id="Pendulum_Squat"]').count()) === 1, "Pendulum Squat is on a friend's list");
  await act(j, "pickInfo", '[data-id="Pendulum_Squat"]');
  const pend = await j.locator("#sheet").innerText();
  check((await j.locator("#sheet ol.steps li").count()) >= 4 && /Watch for/.test(pend) && /quadriceps/.test(pend) && !/No written steps/.test(pend), "and now has steps, cues and links behind it", pend.slice(0, 160));
  await snap(j, "pendulum"); await act(j, "pickBack");

  // ---- Not in a group with the owner: told so, nothing spent
  await j.fill("#exq", "belt squat"); await act(j, "newExercise"); await act(j, "liftLook"); await see(j, "for members of the group");
  check(asked.length === 0 && n("select count(*) from ai_usage") === 0, "someone outside the group cannot use it, and nothing is sent to Claude");
  sql(`with g as (insert into groups (name, code, created_by) values ('Crew', 'ABCDEF', '${K}') returning id) insert into group_members (group_id, user_id) select id, u::uuid from g, unnest(array['${K}','${J}']) u on conflict do nothing`);

  // ---- Look one up, close the sheet, come back to it, check it, add it
  await picker(k); await k.fill("#exq", "belt squat");
  check(/Coach can look up “belt squat”/.test(await k.locator("#exlist").innerText()), "a lift that isn't there offers Coach");
  await act(k, "newExercise"); check((await k.inputValue("#nxn")) === "belt squat", "with the name you searched for already typed");
  await k.fill("#nxnote", "the machine with the belt"); await snap(k, "ask");
  let go; hold = new Promise((r) => (go = r));
  await act(k, "liftLook"); await k.locator("#liftbusy").waitFor(); await snap(k, "busy");
  await k.keyboard.press("Escape"); if (await k.locator("#sheet").count()) await k.evaluate(() => document.querySelector("#sheet [data-close]")?.click());
  if (!(await k.locator("#sheet").count())) { await act(k, "addExercise"); }
  hold = null; go();
  await k.locator('[data-act="liftShow"]').waitFor({ timeout: 15000 });
  check(true, "you can close the sheet while Coach looks: the write-up waits under Add an exercise");
  const first = asked[0];
  check(first.tools?.[0]?.type === "web_search_20250305" && /the machine with the belt/.test(first.messages[0].content) && asked.length === 2 && asked[1].messages[1].content[1].type === "web_search_tool_result", "Coach searches the web, with your note, and a long search is picked up where it paused", String(asked.length));
  check(!/kevin|oura|sleep|example.test/i.test(first.messages[0].content), "only the lift's name and your note are sent, nothing about you");
  await act(k, "liftShow"); await k.locator("#liftcheck").waitFor(); await snap(k, "check");
  const card = await k.locator("#sheet").innerText();
  check(/quadriceps/.test(card) && !/made up muscle/.test(card) && !/spam\.example/.test(card) && (await k.locator("#sheet img").count()) === 0, "the write-up is held to the app's own words: no unknown muscles, no links or code in the steps", card.slice(0, 200));
  const links = await k.locator('#sheet a[href^="https://"]').evaluateAll((a) => a.map((x) => x.href).join(" "));
  check(links === "https://lifts.example/belt-squat", "and only pages the search really returned are listed as sources", links);
  check(n("select count(*) from exercises where source = 'coach'") === 0, "nothing is on the list until you say yes");
  await act(k, "liftAdd"); await see(k, "is on everyone's list"); await k.locator("#sheet").waitFor({ state: "detached" });
  const row = JSON.parse(sql("select row_to_json(e) from exercises e where source = 'coach'"));
  check(row.id === "c_belt_squat" && row.owner_id === null && row.added_by === K && row.primary_muscles.join() === "quadriceps" && row.secondary_muscles.join() === "glutes,adductors" && row.instructions.length === 4, "saying yes puts it on everyone's list", JSON.stringify(row).slice(0, 200));
  let s = await state(k);
  check(s.activities.find((a) => a.open).items.some((i) => i.exercise_id === "c_belt_squat"), "and into the session you were adding it to");

  // ---- The friend's phone
  await j.reload(); await j.waitForFunction(() => (JSON.parse(localStorage.getItem("spotter.v1")).shared || []).length === 1, null, { timeout: 15000 });
  await picker(j); await j.fill("#exq", "hip belt");
  await act(j, "pickInfo", '[data-id="c_belt_squat"]'); const jx = await j.locator("#sheet").innerText(); await snap(j, "friend-info");
  check(/Belt Squat/.test(jx) && /Sit down between your knees/.test(jx) && /Belt squat guide/.test(jx) && !/Take it off/.test(jx), "your friend finds it, by its other name too, with the full write-up", jx.slice(0, 120));
  await act(j, "pickBack"); await act(j, "pickCat", '[data-v="added"]');
  check((await j.locator('#exlist [data-act="pickInfo"]').count()) === 1, "lifts added this way have their own filter, New for everyone"); await snap(j, "friend-list");
  await act(j, "pickCat", '[data-v="quads"]'); check((await j.locator('#exlist [data-id="c_belt_squat"]').count()) > 0, "and show under their muscle");

  // ---- Asking for one that's there costs nothing
  const before = n("select sum(n) from ai_usage");
  await j.fill("#exq", "BELT-squat"); await act(j, "newExercise"); await act(j, "liftLook"); await see(j, "Already on the list");
  check(n("select sum(n) from ai_usage") === before && asked.length === 2, "looking up a lift that's already there points you to it and costs nothing");
  await act(j, "liftUse"); s = await state(j); check(s.activities.find((a) => a.open).items.some((i) => i.exercise_id === "c_belt_squat"), "and one tap uses it");

  // ---- When it goes wrong
  const tryIt = async (name) => { if (await k.locator("#sheet").count()) await k.evaluate(() => document.querySelector("#sheet [data-close]")?.click()); await act(k, "addExercise"); await act(k, "newExercise"); await k.fill("#nxn", name); await act(k, "liftLook"); };
  await tryIt("Zorp press"); await see(k, "No exercise by that name turned up"); check((await k.inputValue("#nxn")) === "Zorp press", "a name that isn't a lift is refused with the reason, and what you typed is kept");
  await tryIt("Ghost press"); await see(k, "could not find a reliable page"); check(n("select count(*) from exercise_drafts") === 0, "a write-up with no real page behind it is refused");
  const u = n(`select n from ai_usage where user_id = '${K}'`); await tryIt("switched off"); await see(k, "Web search is switched off"); check(n(`select n from ai_usage where user_id = '${K}'`) === u, "if web search is off for the key it says so, and the question isn't counted");
  await k.evaluate(() => document.querySelector("#sheet [data-close]")?.click());

  // ---- A lift you made before, with sets on it, becomes everyone's and keeps its history
  await k.evaluate(() => { const s = JSON.parse(localStorage.getItem("spotter.v1")); const mk = (id, name) => ({ id, name, domain: "strength", equipment: "other", primary_muscles: [], region: "lower", load_type: "external", measure: "reps", _d: 1 });
    s.exercises.push(mk("u_aaaaaaaaaaaaaaaa", "Landmine RDL"), mk("u_bbbbbbbbbbbbbbbb", "Handle Cable Curl"));
    s.activities.push({ id: crypto.randomUUID(), domain: "strength", title: "Old legs", started_at: "2026-12-01T12:00:00Z", ended_at: "2026-12-01T13:00:00Z", duration_s: 3600, _d: 1, efforts: [{ id: crypto.randomUUID(), seq: 1, exercise_id: "u_aaaaaaaaaaaaaaaa", set_number: 1, kind: "work", weight: 45, weight_unit: "lb", reps: 10, logged_at: "2026-12-01T12:10:00Z" }] });
    localStorage.setItem("spotter.v1", JSON.stringify(s)); });
  await k.reload(); await k.waitForFunction(() => { const s = JSON.parse(localStorage.getItem("spotter.v1")); return s.exercises.length === 2 && s.exercises.every((x) => x.pushed && !x._d) && s.activities.every((a) => a.open || !a._d); }, null, { timeout: 15000 });
  const mineInfo = async (id) => { await picker(k); await act(k, "pickCat", '[data-v="mine"]'); await act(k, "pickInfo", `[data-id="${id}"]`); };
  await mineInfo("u_aaaaaaaaaaaaaaaa"); await see(k, "Only you have this one"); await snap(k, "mine"); await act(k, "liftMine"); await act(k, "liftLook"); await k.locator("#liftcheck").waitFor({ timeout: 15000 }); await snap(k, "mine-check");
  check((await k.inputValue("#liftname")) === "Landmine RDL" && /Coach wasn't sure/.test(await k.locator("#sheet").innerText()) && /weight and reps/.test(await k.locator("#sheet").innerText()) && !/body weight/.test(await k.locator("#sheet").innerText()), "your own lift keeps your name for it and how you log it, and Coach says when it wasn't sure");
  await act(k, "liftAdd"); await see(k, "is on everyone's list");
  const pr = JSON.parse(sql("select row_to_json(e) from exercises e where id = 'u_aaaaaaaaaaaaaaaa'"));
  check(pr.source === "coach" && pr.owner_id === null && pr.primary_muscles.join() === "hamstrings" && pr.load_type === "external" && n("select count(*) from efforts where exercise_id = 'u_aaaaaaaaaaaaaaaa'") === 1, "it goes on everyone's list with your sets still attached, logged the same way as before", JSON.stringify([pr.source, pr.load_type]));
  s = await state(k); check(!s.exercises.some((x) => x.id === "u_aaaaaaaaaaaaaaaa") && s.shared.length === 2, "and there is only one of it on your phone");

  // ---- Yours, but the library has it already: keep yours, filled in
  await mineInfo("u_bbbbbbbbbbbbbbbb"); await act(k, "liftMine"); await act(k, "liftLook"); await k.locator("#liftcheck").waitFor({ timeout: 15000 }); await snap(k, "same");
  check(/This looks like Standing Biceps Cable Curl/.test(await k.locator("#sheet").innerText()) && (await k.locator('[data-act="liftAdd"]').count()) === 0, "a lift the library already has isn't added twice");
  await act(k, "liftKeep"); await k.waitForTimeout(400); await k.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).exercises.every((x) => !x._d), null, { timeout: 15000 });
  check(sql("select source || ':' || array_to_string(primary_muscles, ',') || ':' || cardinality(instructions) from exercises where id = 'u_bbbbbbbbbbbbbbbb'") === "user:biceps:3" && /Curl the handle up/.test(await k.locator("#sheet").innerText()), "it stays yours, now with its muscles and steps, and syncs");

  // ---- Nobody can write to the shared list directly
  const tok = (p) => p.evaluate(() => { for (const v of Object.values(localStorage)) { const m = v.match(/"at":"(eyJ[^"]+)"/); if (m) return m[1]; } });
  const T = await tok(j), rest = (m, q, b) => fetch("http://127.0.0.1:54321/rest/v1/" + q, { method: m, headers: { authorization: "Bearer " + T, "content-type": "application/json", prefer: "return=representation" }, body: b && JSON.stringify(b) });
  check((await (await rest("GET", "exercises?id=eq.c_belt_squat&select=name")).json())[0].name === "Belt Squat", "test setup: the friend's sign-in works against the database");
  const bad1 = await rest("POST", "exercises", { id: "c_fake", name: "Fake", source: "coach" }), bad2 = await (await rest("PATCH", "exercises?id=eq.c_belt_squat", { name: "Hacked" })).text(), bad3 = await (await rest("DELETE", "exercises?id=eq.c_belt_squat")).text(), bad4 = await rest("GET", "exercise_drafts?select=*");
  check(bad1.status >= 400 && bad4.status >= 400 && sql("select name from exercises where id = 'c_belt_squat'") === "Belt Squat" && bad2 === "[]" && bad3 === "[]", "nobody can add to, change or delete from the shared list except through Coach", [bad1.status, bad2, bad3, bad4.status].join(" "));
  const coach = (T0, b) => fetch("http://127.0.0.1:54321/functions/v1/coach", { method: "POST", headers: { authorization: "Bearer " + T0, "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  sql(`insert into exercise_drafts (id, user_id, data) values ('dddddddd-0000-4000-8000-000000000000', '${K}', '{}')`);
  check(!(await coach(T, { action: "lift_add", draft: "dddddddd-0000-4000-8000-000000000000", name: "X y" })).ok, "someone else's write-up cannot be added with its id");
  check(!(await coach(T, { action: "lift_remove", exercise: "c_belt_squat" })).ok, "a friend cannot take your lift off the list");
  sql(`update ai_usage set n = 8 where user_id = '${J}'`); sql(`insert into ai_usage (user_id, day, n) values ('${J}', current_date, 8) on conflict (user_id, day) do update set n = 8`);
  const capd = await coach(T, { action: "lift_lookup", name: "Jefferson thing" }); check(!capd.ok && /limit of 8/.test(capd.error), "look-ups count toward the daily Coach limit", capd.error);

  // ---- Take it off again
  await picker(k); await k.fill("#exq", "belt squat"); await act(k, "pickInfo", '[data-id="c_belt_squat"]'); await act(k, "liftOff"); await act(k, "liftOffDo"); await see(k, "Off the list");
  await act(k, "addExercise"); await k.fill("#exq", "belt squat");
  check((await k.locator('#exlist [data-id="c_belt_squat"]').count()) === 0 && (await k.evaluate(() => document.body.innerText.includes("Belt Squat"))), "the person who added it can take it off the list, and the session that uses it keeps the name");
  await j.reload(); await j.waitForFunction(() => JSON.parse(localStorage.getItem("spotter.v1")).shared.some((x) => x.id === "c_belt_squat" && x.retired), null, { timeout: 15000 });
  check(true, "and it comes off your friend's list too");
  check(!k.errors.length && !j.errors.length, "no page errors", k.errors.concat(j.errors).join(" | "));
} catch (e) { if (SHOTS) for (const c of browser.contexts()) for (const p of c.pages()) { console.log("  at", p.url(), (p.errors || []).join(" | ")); await snap(p, "stopped-" + browser.contexts().indexOf(c)); } console.log("NOT OK - stopped:", e.message.slice(0, 900)); failed = true; if (log) console.log(log.slice(-1500)); }
finally {
  if (fn) fn.kill(); await browser.close(); app.close(); api.close();
  execFileSync("bash", [path.join(ROOT, "tests/e2e/stack.sh"), "stop", work]);
}
console.log(`passed: ${count()}   failed: ${failed ? 1 : 0}`);
process.exit(failed ? 1 : 0);
