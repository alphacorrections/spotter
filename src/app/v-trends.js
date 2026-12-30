// Trends: strength, endurance, sets and body numbers over time, and what they suggest changing.
// The sums are in engine/trends.mjs. This file draws them and turns a suggestion into real plan edits.
import { S, ex, ymd, nice, finished, easyWeeks, activeBlock, openSession, unit, isKg, allExercises, templates, touchMe, daysBetween } from "./store.js";
import { ACT, CHG, VIEWS, go, render, backTop, sect, icon, esc, pill, sheet, closeSheet, toast } from "./ui.js";
import { easyWeek, alternatives, isNoGo, pos } from "./train.js";
import { describeChanges, applyPlanChanges } from "./v-plans.js";
import { buildTrends, findings, digest, change, pct, GROUPS, groupName } from "../engine/trends.mjs";
import { SOURCES } from "./body-words.js";
import { CLOUD } from "./cloud.js";

const DAY = 86400000, WEEK = 7 * DAY;
const V = { range: 13, metric: "strength", sel: { strength: [], endurance: [], sets: [], body: [] }, under: "sets", at: null, shown: null, fix: null, q: "" };
const RANGES = [[4, "4 wk"], [13, "3 mo"], [26, "6 mo"], [0, "All"]];
const METRICS = [["strength", "Strength"], ["endurance", "Endurance"], ["sets", "Sets"], ["body", "Body"]];
const SAY = {
  strength: "Best set each time, as an estimated one-rep max.",
  endurance: "Weight times reps in an average set: how much work you get through before a set is done.",
  sets: "Hard sets a week. A set counts half for a muscle that only helps.",
  body: "What you log about yourself, week by week.",
};

const make = (health) => buildTrends({ activities: finished(), exerciseOf: ex, easy: easyWeeks(), body: S.body, health });
/** For Coach: the same sums with no health rows at all. Oura's terms do not allow its data to reach an AI model. */
export const coachDigest = () => { try { return digest(make([])); } catch (e) { return null; } };
const log = () => (S.me.settings.trend_log ||= {});
const hidden = (id) => { const h = (S.me.settings.trend_hide || {})[id]; return !!h && h >= ymd(); };
const sinceDays = (d) => daysBetween(d, ymd());
/** Findings to show, without the ones being tried (three weeks) or hidden. */
function open(T) { const b = activeBlock(); return findings(T, { easyNow: !!(b && easyWeek(b)) }).filter((f) => !hidden(f.id) && !(log()[f.id] && sinceDays(log()[f.id].at) < 21)); }

// ---------------------------------------------------------------- what can be drawn
const cm = (r) => (r.unit === "in" ? r.value * 2.54 : +r.value);
const BODY = { weight: "Body weight", waist: "Waist", chest: "Chest size", hips: "Hips", thigh: "Thigh", arm: "Arm", calf: "Calf", shoulders: "Shoulders", neck: "Neck", body_fat_pct: "Body fat", cardio: "Cardio", steps: "Steps", sleep: "Sleep", rhr: "Resting heart rate" };
function bodySeries(T, k) {
  if (k === "cardio") return { unit: "min a week", pts: T.weeks.map((w) => ({ t: w.end, v: w.cardio })) };
  if (k === "steps" || k === "sleep" || k === "rhr") {
    const f = k === "steps" ? "steps" : k === "sleep" ? "sleep_minutes" : "resting_hr", day = new Map();
    for (const h of S.health) if (h[f]) day.set(h.day, Math.max(day.get(h.day) || 0, h[f]));
    const pts = T.weeks.map((w) => { const xs = [...day].filter(([d]) => { const t = Date.parse(d + "T12:00"); return t <= w.end && t > w.end - WEEK; }).map(([, v]) => v); return xs.length ? { t: w.end, v: xs.reduce((a, b) => a + b, 0) / xs.length / (k === "sleep" ? 60 : 1) } : null; }).filter(Boolean);
    return { unit: k === "steps" ? "a day" : k === "sleep" ? "hours" : "bpm", pts };
  }
  const rows = S.body.filter((b) => b.kind === k).sort((a, b) => a.measured_on.localeCompare(b.measured_on)), len = k !== "weight" && k !== "body_fat_pct";
  const v = (r) => (k === "weight" ? (r.unit === unit() ? +r.value : isKg() ? r.value / 2.2046 : r.value * 2.2046) : len ? (isKg() ? cm(r) : cm(r) / 2.54) : +r.value);
  return { unit: k === "weight" ? unit() : len ? (isKg() ? "cm" : "in") : "%", pts: rows.map((r) => ({ t: Date.parse(r.measured_on + "T12:00"), v: v(r) })) };
}
const label = (m, k) => (m === "body" ? BODY[k] : k === "all" ? (m === "sets" ? "All sets" : "Overall") : k.startsWith("x:") ? ex(k.slice(2)).name : groupName(k));
/** One line: { label, unit, pts: [{ t, v, seg }] }. `rel` asks for percent change instead of the number itself. */
function series(T, m, k, from, rel) {
  let u = "%", pts = [];
  if (m === "body") { const b = bodySeries(T, k); u = b.unit; pts = b.pts.filter((p) => p.t >= from); if (rel && pts.length) { const a = (pts.find((p) => p.v) || {}).v || 1; pts = pts.map((p) => ({ t: p.t, v: (p.v / a - 1) * 100 })); u = "%"; } }
  else if (k.startsWith("x:")) {
    const L = T.lifts.get(k.slice(2)); if (!L) return { label: label(m, k), unit: "", pts: [] };
    if (m === "sets") { u = "sets"; pts = T.weeks.filter((w) => w.end >= from).map((w) => ({ t: w.end, v: L.points.filter((p) => p.i === w.i).reduce((n, p) => n + p.sets, 0) })); }
    else {
      const f = m === "strength" ? "s" : "e", ps = L.real.filter((p) => p.t >= from), md = ps.length ? ps[ps.length - 1].mode : "load";
      u = rel ? "%" : md === "load" ? unit() + (m === "endurance" ? " a set" : "") : md === "reps" ? "reps" : "sec";
      pts = rel ? ps.map((p) => ({ t: p.t, v: pct(p[f] - ps[0][f]) })) : ps.filter((p) => p.mode === md).map((p) => ({ t: p.t, v: m === "strength" ? p.best : p.work, seg: p.seg, top: p.top }));
    }
  } else {
    const g = k === "all" ? T.all : T.groups[k];
    if (m === "sets") { u = "sets"; pts = T.weeks.map((w, i) => ({ t: w.end, v: g.sets[i] })).filter((p) => p.t >= from); }
    else { const raw = T.weeks.map((w, i) => ({ t: w.end, v: g[m][i] })).filter((p) => p.v != null && p.t >= from), a = raw.length ? raw[0].v : 0; pts = raw.map((p) => ({ t: p.t, v: pct(p.v - a) })); }
  }
  return { label: label(m, k), unit: u, pts };
}
function options(T, m) {
  if (m === "body") return Object.keys(BODY).filter((k) => bodySeries(T, k).pts.filter((p) => p.v).length >= 2);
  return ["all", ...GROUPS.map((g) => g.key).filter((k) => T.groups[k].all.length), ...[...T.lifts.values()].filter((L) => L.real.length >= 2).sort((a, b) => b.last - a.last || b.real.length - a.real.length).map((L) => "x:" + L.id)];
}
/** What is on the graph for this measure: as many as you like, each keeping its own colour while others come and go. */
function picks(T) {
  const ok = options(T, V.metric), cur = V.sel[V.metric].filter((s) => ok.includes(s.k));
  if (!cur.length && ok.length) cur.push({ k: ok[0], c: 1 });
  return (V.sel[V.metric] = cur);
}
const free = (cur) => { for (let c = 1; ; c++) if (!cur.some((s) => s.c === c)) return c; };
/** Ten colours. Past ten they come round again, dashed. */
const hue = (c) => `c${((c - 1) % 10) + 1}${c > 10 ? " dash" : ""}`;
const MANY = 4;   // from here on, lines are named at their ends and a tap picks one out
const SEL_KEY = "spotter.trends";
try { const o = JSON.parse(localStorage.getItem(SEL_KEY) || "null"); for (const m in V.sel) if (o && Array.isArray(o[m])) V.sel[m] = o[m].filter((s) => s && typeof s.k === "string" && s.c > 0); } catch (e) { /* the picks are a convenience */ }
const keepSel = () => { try { localStorage.setItem(SEL_KEY, JSON.stringify(V.sel)); } catch (e) { /* as above */ } };
const num = (v, u) => (u === "%" ? (v > 0.05 ? "+" : v < -0.05 ? "−" : "") + Math.abs(v).toFixed(1).replace(/\.0$/, "") + "%" : u === "a day" ? Math.round(v).toLocaleString() : u === "hours" ? `${Math.floor(v)}h ${String(Math.round((v % 1) * 60)).padStart(2, "0")}m` : String(Math.abs(v) < 100 ? Math.round(v * 10) / 10 : Math.round(v)));
const units = (u) => (u === "%" || u === "hours" ? "" : " " + u);

// ---------------------------------------------------------------- the graph
const W = 340, PL = 38, PT = 12, PB = 22, UH = 58;
function ticks(lo, hi) {
  const span = hi - lo || 1, raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw), out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
function chart(T, lines, from) {
  const many = lines.length >= MANY, named = many && lines.length <= 12, H = many ? 270 : 186, PR = named ? 92 : 10, sel = V.sel[V.metric], foc = lines.length > 1 && sel.some((s) => s.k === V.focus) ? V.focus : null;
  const all = lines.flatMap((l) => l.pts), t0 = Math.max(from, Math.min(...all.map((p) => p.t))), t1 = T.now, ys = all.map((p) => p.v), bars = V.metric === "sets" && lines.length === 1, isPct = lines[0].unit === "%";
  let lo = Math.min(...ys), hi = Math.max(...ys); if (isPct) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } if (V.metric === "sets" || lines[0].unit === "min a week") lo = 0;
  const pad = (hi - lo || Math.abs(hi) * 0.1 || 1) * 0.1; if (lo !== 0) lo -= pad; hi += pad;
  const X = (t) => PL + ((t - t0) / (t1 - t0 || 1)) * (W - PL - PR), Y = (v) => PT + (1 - (v - lo) / (hi - lo || 1)) * (H - PT - PB);
  const clip = (t) => Math.max(PL, Math.min(W - PR, X(t)));
  const under = V.under !== "none" && !(V.metric === "sets") && V.metric !== "body" ? strip(T, foc || (many ? "all" : sel[0].k), t0) : null, HH = H + (under ? UH + 18 : 0);
  const bands = easyWeeks().map((w) => [Date.parse(w.from + "T00:00"), Date.parse(w.to + "T23:59")]).filter(([, b]) => b > t0).map(([a, b]) => `<rect class="tr-easy" x="${clip(a).toFixed(1)}" y="${PT}" width="${Math.max(2, clip(b) - clip(a)).toFixed(1)}" height="${H - PT - PB}"></rect>`).join("");
  const marks = Object.values(log()).map((x) => Date.parse(x.at + "T12:00")).filter((t) => t > t0 && t < t1).map((t) => `<line class="tr-mark" x1="${X(t).toFixed(1)}" x2="${X(t).toFixed(1)}" y1="${PT}" y2="${H - PB}"></line>`).join("");
  const bw = Math.max(3, Math.min(20, (W - PL - PR) / Math.max(1, lines[0].pts.length) - 2));
  const body = bars ? lines[0].pts.filter((p) => X(p.t) - PL > 2).map((p) => `<rect class="tr-bar ${hue(V.sel.sets[0].c)}" x="${barX(X(p.t), bw)}" y="${Y(p.v).toFixed(1)}" width="${barW(X(p.t), bw)}" height="${Math.max(0, Y(0) - Y(p.v)).toFixed(1)}" rx="2"></rect>`).join("")
    : lines.map((l, i) => ({ l, i })).sort((a, b) => (sel[a.i].k === foc) - (sel[b.i].k === foc)).map(({ l, i }) => { const c = hue(sel[i].c) + (foc ? (sel[i].k === foc ? " on" : " off") : ""), last = l.pts[l.pts.length - 1]; return `<path class="tr-line ${c}" d="${l.pts.map((p, j) => `${j && (p.seg ?? 0) === (l.pts[j - 1].seg ?? 0) ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join("")}"></path>` + (l.pts.length <= 16 && lines.length === 1 ? l.pts.map((p) => `<circle class="tr-dot ${c}" cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.6"></circle>`).join("") : "") + (last ? `<circle class="tr-dot ${c}" cx="${X(last.t).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="${many ? 3 : 4}"></circle>` : ""); }).join("") + (named ? ends(lines, sel, foc, X, Y, H, PR) : "");
  V.shown = { t0, t1, lines, X, Y, HH, under, PR };
  const u = under ? `<g transform="translate(0 ${H + 14})"><text class="tr-ut" x="${PL}" y="-3">${esc(under.label)}</text>${under.pts.map((p) => { const h = (p.v / under.max) * (UH - 14), w = bwOf(t0, t1, PR); return p.v && X(p.t) - PL > 2 ? `<rect class="tr-under" x="${barX(X(p.t), w)}" y="${(UH - 6 - h).toFixed(1)}" width="${barW(X(p.t), w)}" height="${h.toFixed(1)}" rx="2"></rect>` : ""; }).join("")}<line class="tr-base" x1="${PL}" x2="${W - PR}" y1="${UH - 6}" y2="${UH - 6}"></line><text x="${PL - 6}" y="16" text-anchor="end">${num(under.max, under.unit === "a day" ? "a day" : "")}</text></g>` : "";
  return `<div class="chart trchart" id="trchart"><svg viewBox="0 0 ${W} ${HH}" role="img" aria-label="${esc(lines.map((l) => l.label).join(", "))} over time"><g class="grid">${ticks(lo, hi).map((v) => `<line class="${isPct && v === 0 ? "zero" : ""}" x1="${PL}" x2="${W - PR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"></line><text x="${PL - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${isPct ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v) + "%" : v >= 10000 ? v / 1000 + "k" : v}</text>`).join("")}</g>${bands}${marks}${body}
    <text x="${PL}" y="${H - 5}">${esc(nice(new Date(t0).toISOString()))}</text><text x="${W - PR}" y="${H - 5}" text-anchor="end">Today</text>${u}<g id="trhair"></g></svg></div>`;
}
const barX = (x, w) => Math.max(PL, x - w).toFixed(1), barW = (x, w) => (x - Math.max(PL, x - w)).toFixed(1);
/** Each line's name beside its end, spread out so none overlap, with a thin lead back to the line. */
function ends(lines, sel, foc, X, Y, H, PR) {
  const GAP = 13.5, xs = lines.map((l, i) => { const p = l.pts[l.pts.length - 1]; return p ? { i, x: X(p.t), y: Y(p.v), at: Y(p.v) } : null; }).filter(Boolean).sort((a, b) => a.y - b.y);
  for (let i = 0; i < xs.length; i++) xs[i].at = Math.max(xs[i].y, i ? xs[i - 1].at + GAP : PT + 2);
  let low = H - PB - 2; for (let i = xs.length - 1; i >= 0; i--) { xs[i].at = Math.min(xs[i].at, low); low = xs[i].at - GAP; }
  const x0 = W - PR;
  return xs.map((e) => { const s = sel[e.i], n = lines[e.i].label, k = foc ? (s.k === foc ? " on" : " off") : ""; return `<path class="tr-lead ${hue(s.c)}${k}" d="M${(e.x + 4).toFixed(1)} ${e.y.toFixed(1)}L${x0 + 9} ${e.at.toFixed(1)}h3"></path><text class="tr-end${k}" data-act="trFocus" data-k="${esc(s.k)}" x="${x0 + 14}" y="${(e.at + 3.5).toFixed(1)}">${esc(n.length > 15 ? n.slice(0, 14).trim() + "…" : n)}</text>`; }).join("");
}
const bwOf = (t0, t1, PR) => Math.max(2, Math.min(18, (W - PL - PR) / Math.max(1, (t1 - t0) / WEEK) - 2));
const UNDER = [["sets", "Sets a week"], ["cardio", "Cardio minutes"], ["steps", "Steps"], ["sleep", "Sleep"], ["none", "Nothing"]];
function strip(T, k, t0) {
  let pts, lb, u = "";
  if (V.under === "sets") { const s = series(T, "sets", k, t0, false); pts = s.pts; lb = `${s.label === "All sets" ? "All" : s.label}: sets a week`; }
  else { const b = bodySeries(T, V.under); pts = b.pts.filter((p) => p.t >= t0); u = b.unit; lb = `${BODY[V.under]}, ${b.unit === "hours" ? "hours a night" : b.unit}`; }
  const max = Math.max(1, ...pts.map((p) => p.v)); return pts.some((p) => p.v) ? { pts, label: lb, unit: u, max } : null;
}

/** The numbers under the graph: the latest, or wherever your finger is. */
function readout(t) {
  const s = V.shown; if (!s) return "";
  const many = s.lines.length >= MANY, sel = V.sel[V.metric], foc = sel.some((x) => x.k === V.focus) ? V.focus : null, last = (l) => (l.pts.length ? l.pts[l.pts.length - 1].v : -1e9);
  const order = s.lines.map((l, i) => i); if (many) order.sort((a, b) => last(s.lines[b]) - last(s.lines[a]));
  return `<div class="trread${many ? " many" : ""}"><span class="small muted">${t == null ? "Now, and the change on this graph" : "Around " + esc(nice(new Date(t).toISOString()))}</span>` + order.map((i) => {
    const l = s.lines[i], ps = l.pts, p = t == null ? ps[ps.length - 1] : ps.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), ps[0]); if (!p) return "";
    const run = ps.filter((q) => (q.seg ?? 0) === (p.seg ?? 0)), d = p.v - run[0].v, extra = l.unit === "%" ? "" : t == null && V.metric !== "sets" && run.length > 1 && run[0].v ? ` <em class="small muted">${num((d / run[0].v) * 100, "%")}</em>` : "";
    const top = p.top && p.top.weight && V.metric === "strength" ? ` <em class="small muted">${p.top.weight} × ${p.top.reps}</em>` : "";
    const inner = `<i class="trkey ${hue(sel[i].c)}"></i><span>${esc(l.label)}</span><b>${esc(num(p.v, l.unit))}${esc(units(l.unit))}${extra}${top}</b>`;
    return s.lines.length > 1 ? `<button type="button" class="trv${foc ? (sel[i].k === foc ? " on" : " off") : ""}" data-act="trFocus" data-k="${esc(sel[i].k)}" aria-pressed="${sel[i].k === foc}">${inner}</button>` : `<div class="trv">${inner}</div>`;
  }).join("") + (s.under && t != null ? (() => { const p = s.under.pts.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)); return `<div class="trv"><i class="trkey cu"></i><span>${esc(s.under.label.split(",")[0])}</span><b>${esc(num(p.v, s.under.unit))}</b></div>`; })() : "") + `</div>`;
}
function scrub(ev) {
  const el = ev.target.closest && ev.target.closest("#trchart"); if (!el || !V.shown || (ev.type === "pointermove" && ev.pointerType !== "mouse" && !ev.buttons && !ev.pressure)) return;
  const r = el.querySelector("svg").getBoundingClientRect(), s = V.shown, x = ((ev.clientX - r.left) / r.width) * W, want = s.t0 + ((x - PL) / (W - PL - s.PR)) * (s.t1 - s.t0);
  const ts = s.lines.flatMap((l) => l.pts.map((p) => p.t)); if (!ts.length) return;
  const t = ts.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), ts[0]), hx = s.X(t).toFixed(1);
  document.getElementById("trhair").innerHTML = `<line class="tr-hair" x1="${hx}" x2="${hx}" y1="${PT}" y2="${s.HH - 6}"></line>` + (V.metric === "sets" && s.lines.length === 1 ? "" : s.lines.map((l, i) => { if (s.lines.length > 3 && V.focus && V.sel[V.metric].some((x) => x.k === V.focus) && V.sel[V.metric][i].k !== V.focus) return ""; const p = l.pts.find((q) => Math.abs(q.t - t) < DAY); return p ? `<circle class="tr-dot ${hue(V.sel[V.metric][i].c)}" cx="${s.X(p.t).toFixed(1)}" cy="${s.Y(p.v).toFixed(1)}" r="4.5"></circle>` : ""; }).join(""));
  document.getElementById("trread").innerHTML = readout(t);
}
document.addEventListener("pointerdown", scrub); document.addEventListener("pointermove", scrub);

// ---------------------------------------------------------------- suggestions, and turning one into plan edits
const setsOf = (b, sl) => sl.sets ?? b.plan.roles?.[sl.role]?.sets ?? 3;
/** The real edits behind a suggestion: { changes, options } or null when this plan has nothing to change. */
function plan(T, f) {
  const b = activeBlock(), x = f.fix; if (!b || !x) return null;
  if (x.type === "easy") return easyWeek(b) ? null : { changes: [{ op: "easy_week", until: ymd(new Date(Date.now() + 6 * DAY)), resume_week: Math.min(pos(b).week, b.plan.weeks) }] };
  if (x.type === "rest") return (S.me.settings.rest || "standard") === "long" ? null : { changes: [{ op: "rest_time", mode: "long" }] };
  const slots = b.plan.sessions.flatMap((s) => s.slots).filter((sl) => sl.role !== "finisher" && sl.measure !== "seconds");
  if (x.type === "sets") {
    const g = T.groups[x.group], stuck = new Set(g.stuck.map((L) => L.id)), cr = (id) => { const L = T.lifts.get(id); return L ? L.credits[x.group] || 0 : 0; };
    const mine = slots.filter((sl) => cr(sl.exercise) >= 1 && setsOf(b, sl) + x.by >= 1 && setsOf(b, sl) + x.by <= 6).sort((p, q) => (stuck.has(q.exercise) - stuck.has(p.exercise)) || (x.by > 0 ? setsOf(b, p) - setsOf(b, q) : setsOf(b, q) - setsOf(b, p)));
    return mine.length ? { changes: mine.slice(0, 2).map((sl) => ({ op: "sets", slot: sl.key, sets: setsOf(b, sl) + x.by })) } : null;
  }
  if (x.type === "swap") {
    const sl = slots.filter((q) => q.exercise === x.lift); if (!sl.length) return null;
    const inPlan = new Set(slots.map((q) => q.exercise)), known = JSON.stringify(templates), alts = alternatives(x.lift, allExercises(), "gym").filter((e) => !inPlan.has(e.id) && !isNoGo(e.id));
    const best = alts.map((e, i) => ({ e, s: (T.lifts.has(e.id) ? 2 : 0) + (known.includes(`"${e.id}"`) ? 3 : 0) + (e.mechanic === ex(x.lift).mechanic ? 2 : 0) - i / 1000 })).sort((p, q) => q.s - p.s).slice(0, 4).map((q) => q.e);
    return best.length ? { options: best, make: (to) => sl.map((q) => ({ op: "swap", slot: q.key, to })) } : null;
  }
  return null;
}
const TONE = { bad: ["Slipping", "bad"], warn: ["Look at this", "warn"], low: ["Low", "plain"], info: ["Note", "plain"], ok: ["Working", "ok"] };
const src = (keys) => { const xs = keys.map((k) => SOURCES.find((s) => s[0] === k)).filter(Boolean); return xs.length ? `<p class="small muted trsrc">The science: ${xs.map((s) => `<a href="${esc(s[4])}" target="_blank" rel="noopener noreferrer">${esc(s[1])}</a>`).join(" · ")}</p>` : ""; };
function card(T, f) {
  const p = f.fix && f.fix.type !== "lookup" ? plan(T, f) : null, look = f.fix && f.fix.type === "lookup" && CLOUD.ready() && CLOUD.on();
  return `<div class="glass pad trfind" data-f="${esc(f.id)}"><div class="trh"><b>${esc(f.title)}</b>${pill(...TONE[f.tone])}</div><p>${esc(f.seen)}</p>${f.why ? `<p>${esc(f.why)}</p>` : ""}<p><b>Try:</b> ${esc(f.tip)}</p>${src(f.src)}
    <div class="tracts">${p ? `<button class="tp-btn tp-sm" data-act="trFix" data-id="${esc(f.id)}">See the change</button>` : look ? `<button class="tp-btn tp-sm" data-act="liftMine" data-id="${esc(f.fix.lift)}">Look one up</button>` : ""}${f.group ? `<button class="tp-btn tp-ghost tp-sm" data-act="trGroup" data-k="${f.group}">Graph it</button>` : ""}<button class="tp-btn tp-ghost tp-sm" data-act="trHide" data-id="${esc(f.id)}">Hide</button></div></div>`;
}
ACT.trFix = (d) => {
  const T = make(S.health), f = open(T).find((x) => x.id === d.id), p = f && plan(T, f); if (!p) return toast("There is nothing in this plan to change");
  if (openSession()) return toast("Finish the session you have open first");
  V.fix = { f, p, to: p.options ? p.options[0].id : null }; fixSheet();
};
function fixSheet() {
  const { f, p, to } = V.fix, ch = p.options ? p.make(to) : p.changes, lines = describeChanges(activeBlock(), ch);
  sheet("Make this change?", `<p class="small muted">${esc(f.title)}. ${esc(f.tip)}</p>
    ${p.options ? `<label class="tp-label">Swap in</label><div class="chips">${p.options.map((e) => `<button type="button" class="chip${e.id === to ? " on" : ""}" data-act="trTo" data-id="${esc(e.id)}">${esc(e.name)}</button>`).join("")}</div>` : ""}
    <ul class="tips mt" id="trlines">${lines.map((l) => `<li class="${l.ok ? "" : "muted"}">${esc(l.text)}${l.ok ? "" : ` <em class="small warnt">(${esc(l.problem)})</em>`}</li>`).join("")}</ul>
    <p class="small muted mt">Trends marks today on the graph and tells you in three weeks if it helped. You can change it back any time in Plans.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Not now</button><button class="tp-btn" data-act="trApply" ${lines.some((l) => l.ok) ? "" : "disabled"}>Make the change</button></div>`);
}
ACT.trTo = (d) => { V.fix.to = d.id; fixSheet(); };
ACT.trApply = () => {
  const b = activeBlock(), x = V.fix; if (!b || !x) return closeSheet();
  if (openSession()) return toast("Finish the session you have open first");
  const ch = x.p.options ? x.p.make(x.to) : x.p.changes, did = describeChanges(b, ch).filter((l) => l.ok).map((l) => l.text).join("; ");
  if (!applyPlanChanges(b, ch)) return toast("Nothing could be changed");
  log()[x.f.id] = { at: ymd(), did: did.slice(0, 240), group: x.f.group || null, title: x.f.title }; touchMe();
  V.fix = null; closeSheet(); render(); toast("Plan updated");
};
ACT.trHide = (d) => { (S.me.settings.trend_hide ||= {})[d.id] = ymd(new Date(Date.now() + 14 * DAY)); touchMe(); render(); toast("Hidden for two weeks"); };
/** Changes you made from here, and how they turned out. */
function trying(T) {
  const xs = Object.entries(log()).filter(([, x]) => sinceDays(x.at) < 56).sort((a, b) => b[1].at.localeCompare(a[1].at)); if (!xs.length) return "";
  return sect("Changes you're trying") + `<div class="glass pad">` + xs.map(([, x]) => {
    const n = sinceDays(x.at), line = x.group ? T.groups[x.group].strength : T.all.strength, c = change(line, Math.max(1, Math.round(n / 7))), who = x.group ? groupName(x.group) : "Overall";
    return `<div class="trtry"><b>${esc(x.did)}</b><span class="small muted">Since ${esc(nice(x.at))}. ${n < 21 ? `${n < 7 ? "Too soon to judge" : c == null ? "Too soon to judge" : `${esc(who)} strength ${num(c, "%")} so far`}. Give it until ${esc(nice(ymd(new Date(Date.parse(x.at + "T12:00") + 21 * DAY))))}.` : c == null ? "Not enough sessions since to say." : `${esc(who)} strength ${num(c, "%")} since then. ${c >= 1 ? "It looks like it helped." : c > -1 ? "No real change yet." : "It has not helped so far."}`}</span></div>`;
  }).join("") + `</div>`;
}

// ---------------------------------------------------------------- the screen
const ST = { up: ["Climbing", "ok"], level: ["Level", "plain"], dip: ["Dipped", "warn"], flat: ["Levelled off", "warn"], down: ["Slipping", "bad"], early: ["Too soon", "plain"], away: ["Resting", "plain"] };
VIEWS.trends = () => {
  let h = backTop("Trends", "Progress", "trBack", `<button class="ibtn" data-act="trHow" aria-label="How this works">${icon("bulb")}</button>`);
  const T = make(S.health);
  if (T.sessions < 2) return h + `<div class="glass"><div class="empty">Two lifting sessions start a line here. Four or more and it begins to tell you what is working.</div></div>`;
  const cur = picks(T), from = V.range ? T.now - V.range * WEEK - DAY : 0, m = V.metric;
  h += `<div class="trtop"><div class="seg" role="group" aria-label="How far back">${RANGES.map(([v, l]) => `<button type="button" data-act="trRange" data-v="${v}" class="${v === V.range ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="seg mt" role="group" aria-label="What to measure">${METRICS.map(([v, l]) => `<button type="button" data-act="trMetric" data-v="${v}" class="${v === m ? "on" : ""}">${l}</button>`).join("")}</div></div>`;
  let raw = cur.map((s) => series(T, m, s.k, from, false)); const rel = raw.length > 1 && (new Set(raw.map((l) => l.unit)).size > 1 || (m !== "sets" && m !== "body"));
  if (rel) raw = cur.map((s) => series(T, m, s.k, from, true));
  const ok = raw.some((l) => l.pts.length >= 2) ? raw : null;
  h += `<div class="glass pad trcard"><div class="chips">${cur.length >= MANY ? `<button type="button" class="chip" data-act="trPick">${cur.length} on the graph · Change</button><button type="button" class="chip" data-act="trOne">Clear</button>` : cur.map((s) => `<button type="button" class="chip trsel" data-act="trDrop" data-k="${esc(s.k)}" ${cur.length === 1 ? "disabled" : `aria-label="Take ${esc(label(m, s.k))} off the graph"`}><i class="trkey ${hue(s.c)}"></i>${esc(label(m, s.k))}${cur.length > 1 ? " ×" : ""}</button>`).join("") + `<button type="button" class="chip" data-act="trPick">+ Compare</button>`}</div>
    ${ok ? chart(T, raw, from) + `<div id="trread">${readout(null)}</div>` : `<div class="empty">Not enough in this stretch to draw a line. Try a longer one.</div>`}
    <p class="small muted">${cur.length > 1 && ok ? "Tap a name to pick out its line. " : ""}${esc(SAY[m])}${rel ? " Compared as change since the start, so different weights can share one graph." : ""}${ok && raw.some((l) => new Set(l.pts.map((p) => p.seg ?? 0)).size > 1) ? " A gap in the line means the weights jumped by a third or more: a different machine, or logged another way." : ""}${easyWeeks().length ? " Shaded: an easy week." : ""}</p>
    ${m === "strength" || m === "endurance" ? `<label class="trunder"><span class="small muted">Show under it</span><select class="tp-input" data-chg="trUnder">${UNDER.filter(([k]) => k === "sets" || k === "none" || bodySeries(T, k).pts.some((p) => p.v)).map(([k, l]) => `<option value="${k}"${k === V.under ? " selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}</div>`;

  const fs = open(T);
  h += sect("What stands out") + (fs.length ? fs.slice(0, 5).map((f) => card(T, f)).join("") : `<div class="glass"><div class="empty">${T.sessions < 4 ? "A few more sessions and this starts spotting plateaus." : "Nothing needs changing right now. Keep adding a rep, then a little weight."}</div></div>`);
  h += `<div class="glass pad trask"><b>Want a closer look?</b><p class="small muted">Coach reads these trends with your plan and goal, then says what it would change and why. Uses 1 of your Coach questions.</p><button class="tp-btn tp-block" data-act="askTrends">${icon("spark")} Ask Coach to review my trends</button></div>`;
  h += trying(T);

  const gs = GROUPS.map((g) => T.groups[g.key]).filter((g) => g.all.length);
  h += sect("Every muscle") + `<div class="glass">` + gs.map((g) => `<button class="tp-row" data-act="trGroup" data-k="${g.key}"><span class="tp-t"><b>${esc(g.label)}</b><span>${g.ch4 == null ? "" : `${num(g.ch4, "%")} in 4 weeks · `}${g.typical} sets a week</span></span>${pill(...(ST[g.status] || ST.level))}</button>`).join("") + `</div>`;
  return h;
};
ACT.goTrends = () => go("trends");
ACT.trBack = () => go("progress");
ACT.trRange = (d) => { V.range = +d.v; render(); };
ACT.trMetric = (d) => { V.metric = d.v; render(); };
CHG.trUnder = (v) => { V.under = v; render(); };
ACT.trDrop = (d) => { const c = V.sel[V.metric]; if (c.length > 1) V.sel[V.metric] = c.filter((s) => s.k !== d.k); keepSel(); render(); };
ACT.trGroup = (d) => { if (V.metric === "body") V.metric = "strength"; V.sel[V.metric] = [{ k: d.k, c: 1 }]; V.focus = null; keepSel(); render(); scrollTo(0, 0); };
ACT.trFocus = (d) => { V.focus = V.focus === d.k ? null : d.k; render(); };
ACT.trOne = () => { V.sel[V.metric] = []; V.focus = null; keepSel(); render(); };
ACT.trAll = (d) => {
  const ks = shownPicks().filter((k) => k !== "all" && k.startsWith("x:") === (d.g === "lifts")), c = V.sel[V.metric];
  if (ks.every((k) => c.some((s) => s.k === k))) { V.sel[V.metric] = c.filter((s) => !ks.includes(s.k)); }
  else { if (c.length === 1 && c[0].k === "all") c.length = 0; for (const k of ks) if (!c.some((s) => s.k === k)) c.push({ k, c: free(c) }); }
  V.focus = null; render(); keepSel(); drawPick();
};
ACT.trPick = () => { V.q = ""; pickSheet(); };
function pickSheet() {
  sheet("What to graph", `<p class="small muted">Pick as many as you like.</p>${V.metric === "body" ? "" : `<input class="tp-input mt" id="trq" placeholder="Find a lift" aria-label="Find a lift" autocomplete="off">`}<div id="trlist"></div><div class="acts"><button class="tp-btn" data-close>Done</button></div>`);
  const q = document.getElementById("trq"); if (q) q.addEventListener("input", () => { V.q = q.value; drawPick(); });
  drawPick();
}
function shownPicks() {
  const T = make(S.health), m = V.metric, q = V.q.trim().toLowerCase(), all = options(T, m).filter((k) => !q || label(m, k).toLowerCase().includes(q));
  return [...all.filter((k) => !k.startsWith("x:")), ...all.filter((k) => k.startsWith("x:")).slice(0, q ? 40 : 24)];
}
function drawPick() {
  const m = V.metric, on = new Set(V.sel[m].map((s) => s.k)), all = shownPicks(), mus = all.filter((k) => !k.startsWith("x:")), ls = all.filter((k) => k.startsWith("x:"));
  const row = (k) => `<button type="button" class="chip${on.has(k) ? " on" : ""}" data-act="trTog" data-k="${esc(k)}" aria-pressed="${on.has(k)}">${esc(label(m, k))}</button>`;
  const part = (t, g, ks) => { const rest = ks.filter((k) => k !== "all"); return ks.length ? `<div class="trpart mt"><span class="label">${t}</span>${rest.length > 1 ? `<button type="button" class="tp-btn tp-ghost tp-sm" data-act="trAll" data-g="${g}">${rest.every((k) => on.has(k)) ? "Clear these" : "Show all"}</button>` : ""}</div><div class="chips mt">${ks.map(row).join("")}</div>` : ""; };
  document.getElementById("trlist").innerHTML = part(m === "body" ? "Body" : "Muscles", "muscles", mus) + part("Lifts", "lifts", ls) || `<div class="empty">Nothing by that name with two sessions logged.</div>`;
}
ACT.trTog = (d) => {
  const c = V.sel[V.metric], i = c.findIndex((s) => s.k === d.k);
  if (i >= 0) { if (c.length === 1) return toast("Keep at least one"); c.splice(i, 1); } else c.push({ k: d.k, c: free(c) });
  keepSel(); render(); drawPick();
};
ACT.trHow = () => sheet("How this works", `<div class="trhow">
  <p><b>Strength.</b> Your best set each session becomes an estimated one-rep max (weight × (1 + reps ÷ 30)). It is a guide, and gets rougher above about 12 reps. A muscle's line is the average change of the lifts that train it, each measured against itself. Swapping a lift never moves the line.</p>
  <p><b>Endurance.</b> Weight times reps in an average set. It climbs when you do more work per set, and usually dips in a heavy, low-rep phase while strength holds.</p>
  <p><b>Fair comparisons.</b> Easy weeks are left out. After more than 16 days off, or a jump of over a third in the weights, a lift is judged fresh from there. Expect fast gains in the first weeks of any lift: some of that is learning it.</p>
  <p><b>Levelled off</b> means no new best in three sessions. <b>Slipping</b> means two sessions running more than 5% under your best, and not climbing back.</p>
  <p><b>Suggestions</b> are rules of thumb from studies of groups of people, matched to your numbers. They can point at a likely cause. They can't prove it. That is why each one asks you to change one thing and check in three weeks.</p>
  <p>Sleep and Oura numbers are used here on your phone only. They are never sent to Coach.</p></div>
  <div class="label mt">Where the numbers come from</div><div class="bsrc">${["sets", "high", "half", "freq", "rest", "vary", "deficit", "deload", "sleep", "mix", "who", "hold"].map((k) => SOURCES.find((s) => s[0] === k)).filter(Boolean).map((s) => `<p><b>${esc(s[1])}.</b> ${esc(s[2])} <a href="${esc(s[4])}" target="_blank" rel="noopener noreferrer">${esc(s[3])}</a></p>`).join("")}</div><div class="acts"><button class="tp-btn" data-close>Close</button></div>`);

/** The card on the Progress page: the overall line and the one thing most worth knowing. */
export function trendCard() {
  const T = make(S.health); if (T.sessions < 4) return "";
  const line = T.all.strength.map((v, i) => (v == null ? null : { i, v })).filter(Boolean).slice(-13), n = line.length - 1; if (n < 2) return "";
  const vs = line.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), X = (i) => 3 + (i / n) * 94, Y = (v) => 31 - ((v - lo) / (hi - lo || 1)) * 26, c = change(T.all.strength, line[n].i - line[0].i), f = open(T)[0];
  return `<button class="glass pad trmini" data-act="goTrends"><span class="trmt"><b>Trends</b><span>Strength ${num(c, "%")} in ${n} weeks</span><span class="small muted">${f ? esc(f.title) : "Nothing needs changing right now"}</span></span><svg class="trspark" viewBox="0 0 100 36" aria-hidden="true"><path class="tr-line c1" d="${line.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join("")}"></path><circle class="tr-dot c1" cx="97" cy="${Y(line[n].v).toFixed(1)}" r="2.6"></circle></svg><span class="tp-chev">${icon("chev")}</span></button>`;
}
