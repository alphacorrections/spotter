// Offline first. Every change is saved on the phone at once and marked dirty.
// When there is a connection and a signed-in account, dirty rows go up and
// anything newer comes down. A dropped connection never loses a set.
import { S, save, saveNow, onSave, sharedRow } from "./store.js";
import { CLOUD } from "./cloud.js";

const ACTIVITY_COLS = ["id", "domain", "title", "block_id", "week", "session_key", "started_at", "ended_at", "duration_s", "link_url", "note", "source", "external_id"];
const EFFORT_COLS = ["id", "seq", "exercise_id", "slot_key", "set_number", "kind", "parent_id", "weight", "weight_unit", "reps", "rir", "per_side",
  "duration_s", "distance_m", "steps", "avg_hr", "hr_zone", "target_weight", "target_reps_low", "target_reps_high", "verdict", "extra", "note", "logged_at"];
const BLOCK_COLS = ["id", "program_id", "program_slug", "group_block_id", "title", "focus", "nutrition_phase", "plan", "status", "position", "started_on", "finished_on"];
const PRIVATE_COLS = ["units", "days_per_week", "session_minutes", "equipment", "no_go", "increments", "sex_for_estimate", "birth_year", "height_cm", "activity_level", "settings"];
// Efforts must all carry the same keys in one request, so missing ones go up as null.
const pick = (row, cols, extra) => Object.assign(Object.fromEntries(cols.map((c) => [c, row[c] === undefined ? null : row[c]])), extra);
// Only clear a row's edit mark if it wasn't edited again while its upload was in flight (_d counts edits).
const clean = (rows, vers) => rows.forEach((r, i) => { r.pushed = 1; delete r._err; if (!vers || r._d === vers[i]) delete r._d; });
// The server read it and said no: trying the same thing again won't help. (No status is no connection, 401 is the sign-in,
// 5xx is the server in trouble: those stop the sync, and it tries again later.)
const refused = (e) => !!(e && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status));
// "Not now" (too many requests, too slow) for one kind of thing: leave that kind for the next try and carry on with the rest.
const notNow = (e) => !!(e && (e.status === 429 || e.status === 408));
let held = null;
const why = (e) => String((e && e.message) || e).slice(0, 160);
/** Send unsent rows. If the server refuses the batch, send them one by one, so a bad row waits alone and everything else gets through. */
async function send(table, rows, make, conflict) {
  if (!rows.length) return;
  const vers = rows.map((r) => r._d);
  try { await CLOUD.upsert(table, rows.map(make), conflict); clean(rows, vers); }
  catch (e) {
    if (notNow(e)) { held = e; return; }
    if (!refused(e)) throw e;
    for (const r of rows) {
      const v = r._d;
      try { await CLOUD.upsert(table, [make(r)], conflict); clean([r], [v]); } catch (e1) { if (notNow(e1)) { held = e1; return; } if (!refused(e1)) throw e1; r._err = why(e1); }
    }
  }
}

export const SYNC = { busy: false, queued: false, listeners: [] };
function emit() { SYNC.listeners.forEach((fn) => fn()); }

/** Rows deleted on this phone come off the server before anything is pulled, so they cannot come back. */
async function pushDeletes() {
  for (const d of S.dels.slice()) {
    try { await CLOUD.del(d.t, "id=eq." + d.id); }
    catch (e) { if (!refused(e) && !notNow(e)) throw e; d._err = why(e); continue; }   // refused: it stays on the list, and pull() keeps the row hidden
    S.dels.splice(S.dels.indexOf(d), 1);
  }
}

async function push() {
  held = null;
  const uid = CLOUD.uid();
  const me = S.me;
  if (me._d && me.display_name) {
    const v = me._d;
    try {
      await CLOUD.upsert("profiles", [{ id: uid, display_name: me.display_name, avatar: me.avatar || null }]);
      await CLOUD.upsert("profile_private", [pick(me, PRIVATE_COLS, { user_id: uid })], "user_id");
      delete me._err; if (me._d === v) delete me._d;
    } catch (e) { if (notNow(e)) held = e; else if (!refused(e)) throw e; else me._err = why(e); }
  }
  const unsent = (rows) => rows.filter((x) => x._d);
  await send("exercises", unsent(S.exercises), (x) => ({
    id: x.id, name: x.name, domain: x.domain || "strength", source: "user", owner_id: uid, equipment: x.equipment || null,
    primary_muscles: x.primary_muscles || [], secondary_muscles: x.secondary_muscles || [], mechanic: x.mechanic || null, unilateral: !!x.unilateral,
    instructions: x.instructions || [], tips: x.tips || [], sources: x.sources || [], region: x.region || null, load_type: x.load_type || "external", measure: x.measure || "reps",
  }));
  await send("programs", unsent(S.programs), (p) => ({ id: p.id, slug: p.slug, version: p.version || 1, owner_id: uid, title: p.title, focus: p.focus, weeks: p.weeks, days_per_week: p.days_per_week, template: p.template }));
  const dirty = S.blocks.filter((x) => x._d), vers = dirty.map((r) => r._d);
  if (dirty.length) {
    const row = (b) => pick(b, BLOCK_COLS, { user_id: uid }), refused1 = (e) => { if (notNow(e)) held = e; return notNow(e) || refused(e); };
    // The only refusals that mean "the group plan this was joined to is gone": the access rule, or the link pointing at nothing.
    const linkGone = (e) => e && (e.code === "42501" || e.code === "23503");
    try { await CLOUD.upsert("blocks", dirty.map(row)); clean(dirty, vers); dirty.forEach((b) => { delete b._err; }); }
    catch (e) {
      if (!refused1(e)) throw e;
      // The server refused the batch. Send the plans one at a time, so one bad plan can't hold up everything after it.
      for (const b of dirty) {
        const v = b._d;
        try { await CLOUD.upsert("blocks", [row(b)]); clean([b], [v]); delete b._err; }
        catch (e1) {
          if (!refused1(e1)) throw e1;
          // The group plan it was joined to is gone (removed, or you left the group): keep the plan, drop the link.
          // Any other refusal (a bad row) keeps the link; the plan stays unsent and tries again next sync.
          let err = e1;
          if (b.group_block_id && linkGone(e1)) { b.group_block_id = null; const v2 = b._d; try { await CLOUD.upsert("blocks", [row(b)]); clean([b], [v2]); delete b._err; err = null; } catch (e2) { if (!refused1(e2)) throw e2; err = e2; } }
          if (err) b._err = String(err.message || err).slice(0, 200);
        }
      }
    }
  }
  // A swap belongs to a plan. If that plan hasn't reached the server yet, its swaps wait with it.
  await send("block_changes", S.changes.filter((x) => x._d && !S.blocks.some((b) => b.id === x.block_id && b._d)),
    (c) => ({ id: c.id, block_id: c.block_id, user_id: uid, slot_key: c.slot_key, from_exercise: c.from_exercise, to_exercise: c.to_exercise, scope: c.scope, reason: c.reason, note: c.note || null, changed_at: c.changed_at }));
  // Sessions go up once they are finished. One still open stays on the phone.
  for (const a of S.activities.filter((x) => x._d && !x.open)) {
    const v = a._d;
    try {
    await CLOUD.upsert("activities", [pick(a, ACTIVITY_COLS, { user_id: uid, source: a.source || "manual" })]);
    const efforts = (a.efforts || []).map((e) => pick(e, EFFORT_COLS, { activity_id: a.id, user_id: uid, kind: e.kind || "work", per_side: !!e.per_side, extra: e.extra || {} }));
    // Parents before children: a drop set points at the set it extends.
    await CLOUD.upsert("efforts", efforts.filter((e) => !e.parent_id));
    await CLOUD.upsert("efforts", efforts.filter((e) => e.parent_id));
    const keep = efforts.map((e) => e.id);
    await CLOUD.del("efforts", `activity_id=eq.${a.id}` + (keep.length ? `&id=not.in.(${keep.join(",")})` : ""));
    if (a.checkin) await CLOUD.upsert("session_checkins", [{ activity_id: a.id, user_id: uid, rating: a.checkin.rating, note: a.checkin.note || null }], "activity_id");
    a.pushed = 1;
    if (a._d === v) delete a._d;
    delete a._err;
    } catch (e) {
      // The server refused this one row. Keep it here, unsent, note why, and carry on with the rest.
      if (notNow(e)) { held = e; break; }
      if (!refused(e)) throw e;
      a._err = why(e);
    }
  }
  await send("body_metrics", unsent(S.body), (b) => ({ user_id: uid, measured_on: b.measured_on, kind: b.kind, value: b.value, unit: b.unit }), "user_id,measured_on,kind");
  await send("daily_health", unsent(S.health), (h) => ({ user_id: uid, day: h.day, source: h.source || "manual", steps: h.steps ?? null, sleep_minutes: h.sleep_minutes ?? null, sleep_score: h.sleep_score ?? null, readiness: h.readiness ?? null, resting_hr: h.resting_hr ?? null, hrv_ms: h.hrv_ms ?? null }), "user_id,day,source");
  await send("saved_links", unsent(S.saved), (l) => ({ id: l.id, user_id: uid, url: l.url, title: l.title, tag: l.tag || null, note: l.note || null, tried_on: l.tried_on || null, created_at: l.created_at }));
  await send("nutrition_targets", unsent(S.nutrition), (n) => ({ id: n.id, user_id: uid, effective_from: n.effective_from, phase: n.phase, maintenance_kcal: n.maintenance_kcal, maintenance_source: n.maintenance_source, target_kcal: n.target_kcal, protein_g: n.protein_g }));
  if (held) throw held;   // everything else is up; this books the next try for what had to wait
}

/** Server rows replace clean local rows. A local row with unsent changes wins and goes up next. */
function merge(local, remote, key = (r) => r.id) {
  const mine = new Map(local.map((r) => [key(r), r]));
  const seen = new Set();
  for (const r of remote) {
    const k = key(r);
    seen.add(k);
    const l = mine.get(k);
    if (!l) local.push(r);
    else if (!l._d) Object.assign(l, r);
    if (l) delete l._gone;
  }
  // Gone from the server and never changed here: it was deleted on another device. One or two at a time, that is what
  // happened. A big share at once looks like the server lost them, so they stay here, marked, until you say which it is.
  const had = local.filter((l) => l.pushed && !l._d), gone = had.filter((l) => !seen.has(key(l)));
  if (gone.length >= 15 || (gone.length >= 3 && gone.length >= had.length * 0.25)) { gone.forEach((l) => { l._gone = 1; }); return; }
  for (const l of gone) local.splice(local.indexOf(l), 1);
}

const SYNCED = () => [S.activities, S.blocks, S.changes, S.programs, S.exercises, S.body, S.health, S.nutrition, S.saved];
/** Things this phone has that the account suddenly doesn't. */
export const missing = () => SYNCED().reduce((n, t) => n + t.filter((r) => r._gone).length, 0);
export function settleMissing(putBack) {
  for (const t of SYNCED()) for (let i = t.length - 1; i >= 0; i--) { const r = t[i]; if (!r._gone) continue; if (putBack) { delete r._gone; r._d = (r._d || 0) + 1; } else t.splice(i, 1); }
  saveNow(); return syncNow();
}
/** Rows the server refused, other than sessions (those have their own line in Settings). */
export const stuck = () => [S.me, ...S.dels, ...SYNCED().slice(1).flat()].filter((r) => r._err);

async function pull() {
  const uid = CLOUD.uid();
  const own = "user_id=eq." + uid;
  const [prof, priv, exs, progs, blocks, changes, acts, checks, body, health, nutr, saved, shared] = await Promise.all([
    CLOUD.get("profiles?id=eq." + uid), CLOUD.get("profile_private?" + own),
    CLOUD.get("exercises?owner_id=eq." + uid), CLOUD.get("programs?owner_id=eq." + uid),
    CLOUD.get("blocks?" + own), CLOUD.all(`block_changes?${own}&order=id`),
    CLOUD.all(`activities?${own}&select=*,efforts(*)&order=started_at,id`),
    CLOUD.all(`session_checkins?${own}&order=activity_id`), CLOUD.all(`body_metrics?${own}&order=measured_on,kind`),
    CLOUD.all(`daily_health?${own}&order=day,source`), CLOUD.get("nutrition_targets?" + own), CLOUD.all(`saved_links?${own}&order=id`),
    CLOUD.get("exercises?source=eq.coach&order=name"),
  ]);
  if (prof[0] && !S.me._d) {
    S.me.display_name = prof[0].display_name; S.me.avatar = prof[0].avatar || null;
    if (priv[0]) for (const c of PRIVATE_COLS) if (priv[0][c] != null) S.me[c] = priv[0][c];
  }
  const byAct = new Map(checks.map((c) => [c.activity_id, c]));
  for (const a of acts) {
    a.pushed = 1;
    a.efforts = (a.efforts || []).sort((x, y) => x.seq - y.seq).map((e) => { delete e.activity_id; delete e.user_id; for (const k in e) if (e[k] === null) delete e[k]; return e; });   // empty fields took a third of the phone's space
    const c = byAct.get(a.id);
    if (c) a.checkin = { rating: c.rating, note: c.note };
    delete a.user_id;
  }
  const dels = new Set(S.dels.map((d) => d.id));   // deleted here, not yet off the server
  const mark = (rows) => rows.map((r) => { r.pushed = 1; delete r.user_id; return r; });
  merge(S.activities, acts.filter((a) => !dels.has(a.id)));
  merge(S.blocks, mark(blocks));
  merge(S.changes, mark(changes));
  merge(S.programs, mark(progs));
  merge(S.exercises, mark(exs).map((x) => { delete x.owner_id; return x; }));
  S.shared = shared.map(sharedRow);
  // A lift of yours that was shared (perhaps from another phone) is the shared one now. Same id, so its history follows.
  { const ids = new Set(S.shared.map((x) => x.id)); S.exercises = S.exercises.filter((x) => !ids.has(x.id)); }
  merge(S.body, mark(body), (r) => r.measured_on + r.kind);
  merge(S.health, mark(health), (r) => r.day + (r.source || "manual"));
  merge(S.nutrition, mark(nutr));
  merge(S.saved, mark(saved.filter((l) => !dels.has(l.id))));
  // Only one block can be the active one. If two devices each started one, keep the newest.
  const active = S.blocks.filter((b) => b.status === "active").sort((a, b) => (b.started_on || "").localeCompare(a.started_on || ""));
  active.slice(1).forEach((b) => { b.status = "paused"; b._d = (b._d || 0) + 1; });
}

// After a failure that may pass, try again by itself: 5 s, 10 s, 20 s ... up to 5 minutes, each at a random point in its
// window so a whole group's phones don't come back at the same moment. Coming online or back to the app tries at once.
let fails = 0, again = null;
function later() {
  clearTimeout(again);
  if (fails > 8) return;
  const top = Math.min(300000, 5000 * 2 ** (fails - 1));
  again = setTimeout(syncNow, top / 2 + Math.random() * (top / 2));
}

export async function syncNow() {
  if (!CLOUD.ready() || !CLOUD.on()) return false;
  // This phone's data belongs to one account. It is never synced into a different one.
  if (!S.owner) { S.owner = CLOUD.uid(); S.owner_email = CLOUD.email(); save(); }
  else if (S.owner !== CLOUD.uid()) return false;
  if (SYNC.busy) { SYNC.queued = true; return false; }
  SYNC.busy = true; emit();
  try {
    await pushDeletes();
    await pull();
    await push();
    S.sync.at = Date.now(); S.sync.error = null; fails = 0; clearTimeout(again); again = null;
  } catch (e) {
    S.sync.error = e.message || "Could not sync";
    if (!CLOUD.lost && !refused(e)) { fails++; later(); }
  }
  SYNC.busy = false;
  saveNow(); emit();
  if (SYNC.queued) { SYNC.queued = false; return syncNow(); }
  return !S.sync.error;
}

function hasDirty() {
  return S.me._d || S.dels.length || [S.exercises, S.programs, S.blocks, S.changes, S.body, S.health, S.nutrition, S.saved].some((t) => t.some((r) => r._d)) || S.activities.some((a) => a._d && !a.open);
}

let timer = null;
export function startSync() {
  onSave(() => {
    if (!CLOUD.on() || !hasDirty()) return;
    clearTimeout(timer);
    if (fails && again) return;   // the server is having trouble: the next try is already booked, and it takes this change too
    timer = setTimeout(syncNow, 1500);
  });
  addEventListener("online", () => { fails = 0; syncNow(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncNow(); });
  if (CLOUD.on()) setTimeout(syncNow, 600);
}
