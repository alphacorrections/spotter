// The Almanac link. Spotter's Settings makes a code; Almanac sends it here and gets the last few months of
// finished workouts and nights back. The code can only read those. It can't change anything, and it can't see
// notes, check-ins, body measurements, groups or friends.
//   signed in:  {action:"new"} -> the code, shown once   {action:"off"}   {action:"status"}
//   with code:  {code:"...", tz} -> { ok, workouts, nights }
// Nights come from Oura. Oura's API terms don't allow its data to reach an AI model, so whoever reads this must
// keep `nights` away from one. Almanac shows them on screen and never sends them to pAIge.
import { cors, dayIn, db, json, userOf } from "../_shared/util.ts";

const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U, so it's hard to misread
const clean = (s: unknown) => String(s ?? "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");
async function hash(code: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("almanac:" + code));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
function zone(tz: unknown): string {
  try { new Intl.DateTimeFormat("en-US", { timeZone: String(tz) }); return String(tz); } catch { return "America/New_York"; }
}
const num = (v: unknown) => (v == null ? null : Number(v));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({})), sql = db();
    if (b.code != null) {
      const code = clean(b.code);
      const who = code.length === 20 ? await sql`update public.almanac_links set used_at = now() where hash = ${await hash(code)} returning user_id` : [];
      if (!who.length) return json({ ok: false, gone: true, error: "That code doesn’t work. Make a new one in Spotter’s Settings." });
      const uid = who[0].user_id, tz = zone(b.tz);
      const acts = await sql`
        select a.id, a.domain, a.title, a.started_at,
               coalesce(a.duration_s, extract(epoch from a.ended_at - a.started_at))::int as secs,
               (select count(*) from public.efforts e where e.activity_id = a.id and e.kind = 'work')::int as sets,
               (select sum(e.distance_m) from public.efforts e where e.activity_id = a.id) as meters,
               (select coalesce(json_agg(json_build_object('n', t.name, 'w', t.weight, 'u', t.weight_unit, 'r', t.reps) order by t.seq), '[]'::json) from (
                  select distinct on (e.exercise_id) x.name, e.weight, e.weight_unit, e.reps, e.seq from public.efforts e join public.exercises x on x.id = e.exercise_id
                  where e.activity_id = a.id and e.kind = 'work' and e.reps is not null order by e.exercise_id, coalesce(e.weight, 0) * e.reps desc) t) as best
        from public.activities a
        where a.user_id = ${uid} and a.ended_at is not null and a.source <> 'oura' and a.started_at > now() - interval '120 days'
        order by a.started_at desc limit 300`;
      const nights = await sql`
        select distinct on (day) day::text as day, sleep_minutes, sleep_score, readiness, resting_hr, hrv_ms, steps from public.daily_health
        where user_id = ${uid} and source = 'oura' and day > current_date - 120 and (sleep_minutes is not null or readiness is not null) order by day desc`;
      return json({
        ok: true,
        workouts: acts.map((a) => ({
          id: a.id, day: dayIn(tz, new Date(a.started_at)), at: a.started_at, kind: a.domain, title: String(a.title).slice(0, 100),
          minutes: a.secs > 0 && a.secs < 86400 ? Math.max(1, Math.round(a.secs / 60)) : null, sets: a.sets || null, meters: num(a.meters),
          // deno-lint-ignore no-explicit-any
          best: (a.best || []).slice(0, 12).map((x: any) => ({ name: String(x.n).slice(0, 60), weight: num(x.w), unit: x.u || null, reps: num(x.r) })),
        })),
        nights: nights.map((n) => ({ day: n.day, minutes: n.sleep_minutes, score: n.sleep_score, readiness: n.readiness, hr: n.resting_hr, hrv: n.hrv_ms, steps: n.steps })),
      });
    }
    const user = await userOf(req);
    if (!user) return json({ ok: false, error: "Sign in again." }, 401);
    if (b.action === "new") {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) => ABC[x & 31]).join(""), h = await hash(code);
      await sql`insert into public.almanac_links (user_id, hash) values (${user.id}, ${h})
                on conflict (user_id) do update set hash = excluded.hash, made_at = now(), used_at = null`;
      return json({ ok: true, code: code.replace(/(.{4})(?=.)/g, "$1-") });
    }
    if (b.action === "off") { await sql`delete from public.almanac_links where user_id = ${user.id}`; return json({ ok: true, on: false }); }
    if (b.action === "status") { const r = await sql`select used_at from public.almanac_links where user_id = ${user.id}`; return json({ ok: true, on: r.length > 0, used: (r[0] && r[0].used_at) || null }); }
    return json({ ok: false, error: "Unknown request." });
  } catch (e) {
    console.error("almanac", e);
    return json({ ok: false, error: "Something went wrong on the server. Try again." });
  }
});
