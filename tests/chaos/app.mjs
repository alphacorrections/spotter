// Break things on purpose and check the app copes. Real app, real Postgres with these migrations, a fake sign-in server.
//   POSTGREST=/path/to/postgrest node tests/chaos/app.mjs            (about 3 minutes)
//   POSTGREST=... node tests/chaos/app.mjs weak,wipe                  (only these)
import http from "node:http"; import os from "node:os"; import { execFileSync } from "node:child_process";
import { chromium, act, onboard, signIn, state, setState, sql, fs, path, API, ROOT } from "../e2e/lib.mjs";
import { startStandin } from "../e2e/standin.mjs";
const PORT = 4183, APP = `http://127.0.0.1:${PORT}/`, STACK = ROOT + "/tests/e2e/stack.sh";
const W = execFileSync("bash", [STACK, "start", process.env.POSTGREST || "/home/claude/vendor-data/postgrest/postgrest"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").pop();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chaos-"));
execFileSync("node", [ROOT + "/tools/build.mjs", "--url", API, "--key", "k", "--out", dir + "/index.html"], { stdio: "ignore" });
for (const f of ["version.json", "manifest.webmanifest", "sw.js", "icon-192.png"]) fs.copyFileSync(ROOT + "/" + f, dir + "/" + f);
let host = "ok", bad = 0, good = 0;
const web = http.createServer((q, r) => {
  if (host === "hang") return; if (host === "503") { r.writeHead(503, { "content-type": "text/html" }); return r.end("<h1>host down</h1>"); }
  const p = new URL(q.url, "http://x").pathname, f = path.join(dir, p === "/" ? "index.html" : p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".html") ? "text/html" : "application/json", "cache-control": "no-store" }); fs.createReadStream(f).pipe(r);
});
await new Promise((k) => web.listen(PORT, "127.0.0.1", k)); const back = await startStandin(54321), b = await chromium.launch();
const ck = (c, l, d) => { if (c) { good++; console.log("ok - " + l); } else { bad++; console.log("NOT OK - " + l + (d === undefined ? "" : " :: " + JSON.stringify(d))); } };
const phone = async (sw) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: sw ? "allow" : "block", reducedMotion: "reduce" }); await c.route(/fonts\.g/, (r) => r.abort()); return c.newPage(); };
const drew = (p, ms) => p.waitForFunction(() => document.querySelector("#app")?.children.length > 0, null, { timeout: ms }).then(() => true, () => false);
const user = async (name) => { const p = await phone(); await p.goto(APP); await onboard(p, name); await p.goto(APP + "#settings"); await act(p, "signIn"); await signIn(p, name + "@x.co"); await p.waitForTimeout(900); return p; };
const sessions = (n) => Array.from({ length: n }, (_, i) => { const t = new Date(Date.now() - (1 + i) * 864e5).toISOString(); return { id: crypto.randomUUID(), domain: "strength", title: "S" + i, started_at: t, ended_at: t, duration_s: 3600, source: "manual", efforts: [{ id: crypto.randomUUID(), seq: 0, exercise_id: "Hammer_Curls", set_number: 1, kind: "work", weight: 30, weight_unit: "lb", reps: 10, logged_at: t }], _d: 1 }; });
const add = (p, n) => setState(p, (s, a) => { s.activities.push(...a); }, sessions(n));
const up = (name) => +sql(`select count(*) from activities a join auth.users u on u.id = a.user_id where u.email = '${name}@x.co'`);
const T = {
  async fonts() { const p = await phone(); await p.context().unroute(/fonts\.g/); await p.context().route(/fonts\.g/, () => {}); p.goto(APP).catch(() => {}); ck(await drew(p, 4000), "Google Fonts hanging: the app still draws at once"); },
  async installed() { const p = await phone(true); await p.goto(APP); await drew(p, 8000); await p.waitForFunction(() => navigator.serviceWorker.controller); await p.reload(); await drew(p, 8000); return p; },
  async weak() { const p = await T.installed(); host = "hang"; const q = await p.context().newPage(), t = Date.now(); q.goto(APP).catch(() => {}); ck(await drew(q, 7000), "host never answers: the saved copy opens in seconds", Date.now() - t); host = "ok"; },
  async down() { const p = await T.installed(); host = "503"; await p.reload(); ck(!/host down/.test(await p.evaluate(() => document.body.innerText)), "host error page: the app opens anyway"); await p.context().setOffline(true); await p.reload(); ck(!/host down/.test(await p.evaluate(() => document.body.innerText)), "and the error page was not saved over the app"); host = "ok"; },
  async hung() { const p = await user("hung"); let n = 0; await p.route(/rest\/v1\/activities/, (r) => (n++ ? r.continue() : undefined)); await add(p, 1); await p.waitForTimeout(56000); ck(up("hung") === 1, "one request that never ends: sync gives up on it and tries again", n); },
  async retry() { const p = await user("retry"); let n = 0; await p.route(/rest\/v1\/activities/, (r) => (n++ < 2 ? r.fulfill({ status: 503, body: "{}" }) : r.continue())); await add(p, 1); await p.waitForTimeout(20000); ck(up("retry") === 1 && n < 8, "server errors: it retries by itself, with growing gaps", n); },
  async poison() {
    const p = await user("poison"); await add(p, 1); await setState(p, (s) => { s.exercises.push({ id: "u_bad", name: "Bad", load_type: "sideways", _d: 1 }); s.body.push({ id: "x", kind: "nonsense", value: 1, unit: "lb", measured_on: "2026-01-01", _d: 1 }); s.dels = [{ t: "activities", id: "not-a-uuid" }]; });
    await p.waitForTimeout(4500); const s = await state(p); ck(up("poison") === 1 && !s.activities[0]._d, "rows the server refuses wait alone, and the workout still syncs", s.sync.error); await p.goto(APP + "#prefs"); ck(/3 other changes could not sync/.test(await p.locator("#app").innerText()), "and Settings says so");
  },
  async twice() { const p = await user("twice"); await add(p, 3); await p.waitForTimeout(3500); await setState(p, (s) => { s.activities.forEach((a) => { a._d = 1; }); }); await p.waitForTimeout(3500); ck(up("twice") === 3 && +sql("select count(*) from efforts e join auth.users u on u.id = e.user_id where u.email = 'twice@x.co'") === 3, "the same workouts sent twice are stored once"); },
  async wipe() {
    const p = await user("wipe"); await add(p, 12); await p.waitForTimeout(4500); const n = up("wipe"); sql("delete from activities where user_id = (select id from auth.users where email = 'wipe@x.co')"); await p.reload(); await p.waitForTimeout(3500);
    ck(n === 12 && (await state(p)).activities.length === 12, "the server loses everything: the phone keeps it"); await p.locator("#alarm").click(); await act(p, "goneBack"); await p.waitForTimeout(4000); ck(up("wipe") === 12, "and can put it back", up("wipe"));
    const one = (await state(p)).activities[0].id; sql(`delete from activities where id = '${one}'`); await p.reload(); await p.waitForTimeout(3500); ck((await state(p)).activities.length === 11, "one workout deleted on another phone still goes from this one");
  },
  async many() { const p = await user("many"); sql("insert into activities (id, user_id, domain, title, started_at, ended_at) select gen_random_uuid(), u.id, 'cardio', 'R', now() - n * interval '1 hour', now() - n * interval '1 hour' from auth.users u, generate_series(1, 2300) n where u.email = 'many@x.co'"); await p.reload(); await p.waitForTimeout(6000); ck((await state(p)).activities.length === 2300, "more rows than one request can carry all arrive", (await state(p)).activities.length); },
  async full() { const p = await phone(); await p.goto(APP); await onboard(p, "Full"); await p.waitForTimeout(200); await p.evaluate(() => { let s = "x".repeat(1 << 20), i = 0; for (;;) { try { localStorage.setItem("pad" + i++, s); } catch (e) { if (s.length < 8) break; s = s.slice(s.length / 2); } } }); await act(p, "start"); await p.waitForTimeout(500); ck(/Not saving/.test(await p.locator("#alarm").innerText().catch(() => "")), "phone storage full: it says so instead of losing sets quietly"); },
  async damaged() { const p = await phone(); await p.goto(APP); await onboard(p, "Dam"); await add(p, 5); await p.evaluate(() => localStorage.setItem("spotter.v1", localStorage.getItem("spotter.v1").slice(0, -20))); await p.reload(); await p.waitForTimeout(600); ck(await p.evaluate(() => (localStorage.getItem("spotter.v1.damaged") || "").includes("Hammer_Curls")), "a damaged save file is set aside, not written over"); },
  async notices() {
    const [u, v, g] = ["1", "2", "3"].map((d) => `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-a${d.repeat(3)}-${d.repeat(12)}`), add1 = () => sql(`insert into activities (id, user_id, domain, title, started_at, ended_at) values (gen_random_uuid(), '${u}', 'strength', 'x', now(), now())`);
    sql(`insert into auth.users (id, email) values ('${u}', 'n1'), ('${v}', 'n2'); insert into profiles (id, display_name) values ('${u}', 'A'), ('${v}', 'B'); insert into groups (id, name, code, created_by) values ('${g}', 'G', 'ABCDEF', '${u}'); insert into group_members (group_id, user_id) values ('${g}', '${u}'), ('${g}', '${v}')`);
    add1(); ck(sql(`select count(*) from notices where user_id = '${v}' and kind = 'workout'`) === "1", "a finished workout tells the group"); sql("alter table push_queue rename to push_queue_x"); let ok = true; try { add1(); } catch (e) { ok = false; } sql("alter table push_queue_x rename to push_queue"); ck(ok, "notifications broken: the workout is saved anyway");
  },
};
for (const k of (process.argv[2] || Object.keys(T).filter((x) => x !== "installed").join()).split(",")) { try { await T[k](); } catch (e) { ck(false, k, e.message.slice(0, 300)); } host = "ok"; }
await b.close(); for (const s of [web, back]) { s.close(); s.closeAllConnections?.(); } execFileSync("bash", [STACK, "stop", W], { stdio: "ignore" });
console.log(`passed: ${good}  failed: ${bad}`); process.exit(bad ? 1 : 0);
