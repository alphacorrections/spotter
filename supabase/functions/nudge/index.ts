// Wakes the phones that have a notice waiting. Called by the database right after it queues one.
// It takes no input and can only wake devices that already have something queued, so it is safe to leave open.
// Every phone is on its own: a bad address or a push service that hangs never costs anyone else their notification.
import { db, each, fault, timed } from "../_shared/util.ts";
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (s: string) => new TextEncoder().encode(s);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
Deno.serve(async () => {
  try {
    const sql = db();
    const rows = await sql`update public.push_queue set pending = false where pending and fetched_at is null and created_at > now() - interval '15 minutes' returning endpoint`;
    const eps = [...new Set(rows.map((r) => r.endpoint as string))];
    if (!eps.length) return Response.json({ ok: true, woke: 0 });
    const k = (await sql`select pub, priv from public.push_keys where id = 1`)[0];
    if (!k) return Response.json({ ok: false, error: "no keys yet" });
    const key = await crypto.subtle.importKey("jwk", k.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    let woke = 0;
    await each(eps, 8, async (ep) => {
      let aud = ""; try { aud = new URL(ep).origin; } catch { await sql`delete from public.push_subs where endpoint = ${ep}`; return; }
      const head = b64u(enc(JSON.stringify({ typ: "JWT", alg: "ES256" }))), claims = b64u(enc(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://alphacorrections.github.io/spotter/" })));
      const sig = b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc(head + "." + claims)));
      // Two tries, with a random wait between them. After that the note waits in the queue for the phone's next wake-up.
      for (let turn = 0; turn < 2; turn++) {
        if (turn) await pause(1000 + Math.random() * 2000);
        const r = await timed(ep, { method: "POST", headers: { Authorization: "vapid t=" + head + "." + claims + "." + sig + ", k=" + k.pub, TTL: "86400", Urgency: "normal", "Content-Length": "0" } }, 8_000).catch(() => null);
        if (r) await r.body?.cancel();
        if (r && r.status >= 200 && r.status < 300) { woke++; await sql`update public.push_subs set last_ok = now(), fails = 0 where endpoint = ${ep}`; return; }
        if (r && (r.status === 404 || r.status === 410)) { await sql`delete from public.push_subs where endpoint = ${ep}`; return; }
        if (r && r.status < 500 && r.status !== 429) break;   // refused: asking again won't change it
      }
      await sql`update public.push_subs set fails = fails + 1 where endpoint = ${ep}`;
    });
    return Response.json({ ok: true, woke });
  } catch (e) { fault("nudge", e); return Response.json({ ok: false, error: "nudge failed" }); }
});
