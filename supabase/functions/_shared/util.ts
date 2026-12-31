// Shared helpers for Spotter's server functions.
// Each function checks the caller's sign-in itself (verify_jwt is off in config.toml),
// and talks to the database directly as the server, so the app never holds a secret key.
import postgres from "npm:postgres@3.4.5";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export function json(o: unknown, status = 200): Response {
  return new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
let _sql: ReturnType<typeof postgres> | null = null;
/* One connection per running copy, given back after ten quiet seconds. The database allows 60 in all, and the app itself
   needs some of them, so a burst of calls here must not use them up. */
export function db() {
  if (!_sql) _sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, idle_timeout: 10, max_lifetime: 600, connect_timeout: 8 });
  return _sql;
}
/* fetch that always ends: no answer in `ms` is an error like any other. */
export const timed = (url: string, init: RequestInit = {}, ms = 10_000): Promise<Response> => fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
/* May this scheduled job run now? Only if it hasn't started in the last four minutes. The address is public, so anyone can
   call it. This makes extra calls cost one small query, and stops two runs overlapping. */
export async function claim(job: string): Promise<boolean> {
  const r = await db()`insert into public.job_runs (job) values (${job}) on conflict (job) do update set at = now() where public.job_runs.at < now() - interval '4 minutes' returning job`;
  return r.length > 0;
}
/* Run `fn` over a list, `size` at a time. One slow or failing item never holds up or stops the rest. */
export async function each<T>(list: T[], size: number, fn: (x: T) => Promise<unknown>): Promise<void> {
  const left = [...list];
  await Promise.all(Array.from({ length: Math.min(size, left.length) }, async () => { for (let x = left.shift(); x !== undefined; x = left.shift()) { try { await fn(x); } catch (e) { fault("item", e); } } }));
}
/* One line of JSON per problem, so the logs can be searched and alerted on. Never put tokens, addresses or health data in it. */
export function fault(where: string, e: unknown): void {
  console.error(JSON.stringify({ level: "error", where, error: String((e as Error)?.message || e).slice(0, 300) }));
}
export type User = { id: string; email: string };
/* Ask the auth server who this access token belongs to. The app sends its publishable key as apikey. */
export async function userOf(req: Request): Promise<User | null> {
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/i.test(auth)) return null;
  const apikey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const r = await timed(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", { headers: { apikey, Authorization: auth } }, 8_000);
  if (r.status >= 500 || r.status === 429) throw new Error("Sign-in could not be checked. Try again in a minute.");   // not the same as signed out
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? { id: u.id, email: u.email || "" } : null;
}
/* yyyy-mm-dd in a time zone */
export function dayIn(tz: string, d: Date | number = Date.now()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
  } catch {
    return new Date(d).toISOString().slice(0, 10);
  }
}
