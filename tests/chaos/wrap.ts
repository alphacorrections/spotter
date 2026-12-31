// Runs a real server function with a fake sign-in, Oura, Claude and push service. FN = which function, MODE = what goes wrong.
if (Deno.env.get("CHAOS_FAST")) { const t = AbortSignal.timeout; AbortSignal.timeout = (ms: number) => t.call(AbortSignal, Math.min(ms, 3000)); }   // don't wait two minutes to see a timeout
const real = globalThis.fetch, used = new Set<string>(); let tokens = 0;
globalThis.fetch = (async (i: any, o: any = {}) => {
  const u = String(i?.url || i);
  if (u.includes("/auth/v1/user")) return Response.json({ id: Deno.env.get("UIDX") });
  if (u.includes("ouraring.com/oauth/token")) { const rt = new URLSearchParams(String(o.body)).get("refresh_token")!; await new Promise((r) => setTimeout(r, 200)); if (used.has(rt)) return Response.json({ error: "invalid_grant" }, { status: 400 }); used.add(rt); tokens++; return Response.json({ access_token: "at" + tokens, refresh_token: "rt" + tokens, expires_in: 86400 }); }
  if (u.includes("api.ouraring.com")) { if (Deno.env.get("MODE") === "ourahang") return await new Promise((_, no) => o.signal?.addEventListener("abort", () => no(o.signal.reason))); return Response.json({ data: [] }); }
  if (u.includes("api.anthropic.com")) return await new Promise((_, no) => o.signal?.addEventListener("abort", () => no(o.signal.reason)));
  if (u.includes("push.example")) { console.log("PUSH", u); if (u.includes("hang")) return await new Promise((_, no) => o.signal?.addEventListener("abort", () => no(o.signal.reason))); return new Response("", { status: 201 }); }
  return real(i, o);
}) as typeof fetch;
await import(Deno.env.get("FN")!);
