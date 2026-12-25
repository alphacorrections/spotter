// Reads body proportions off a photo: given the outline of a person (a mask) and where their joints are,
// measure how wide they are at the same levels the model is measured at. Pure functions; the photo itself
// is handled by the screen and never leaves the phone.
//
// What a photo can give: widths (front photo) and depths (side photo) as a share of your height.
// What it cannot: anything under the skin. Loose clothes, camera angle and posture all move the numbers,
// so every line can be dragged by hand before it is used.

// Pose landmark numbers (MediaPipe Pose).
export const LM = { nose: 0, earL: 7, earR: 8, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28 };

/** Where each ring sits between the joints, taken from the model so photo and model are measured alike. */
export function levelsFrom(head) {
  const A = head.axes.arm, L = head.axes.leg, R = head.rings, sh = A[0][1], hip = L[0][1], trunk = sh - hip;
  const t = (y) => (sh - y) / trunk;
  return {
    shoulders: t(R.shoulders.y), chest: t(R.chest.y), waist: t(R.waist.y), hips: t(R.hips.y), neck: t(R.neck.y), pit: t(head.pit),
    thigh: (hip - R.thigh.y) / (hip - L[1][1]), calf: (L[1][1] - R.calf.y) / (L[1][1] - L[2][1]),
    arm: (sh - R.arm.y) / (sh - A[1][1]), forearm: (A[1][1] - R.forearm.y) / (A[1][1] - A[2][1]),
  };
}

const at = (m, x, y) => (x >= 0 && y >= 0 && x < m.w && y < m.h ? m.data[y * m.w + x] : 0);
/** Stretches of body along one row of the mask: [[x0, x1], ...]. Specks are ignored. */
export function runs(m, y) {
  y = Math.round(y);
  const out = [], min = Math.max(2, Math.round(m.w * 0.006));
  let s = -1;
  for (let x = 0; x <= m.w; x++) {
    const on = x < m.w && at(m, x, y);
    if (on && s < 0) s = x;
    else if (!on && s >= 0) { if (x - s >= min) out.push([s, x - 1]); s = -1; }
  }
  return out;
}
const holding = (rs, x) => rs.find((r) => x >= r[0] - 1 && x <= r[1] + 1) || null;
const nearest = (rs, x) => rs.slice().sort((a, b) => Math.abs((a[0] + a[1]) / 2 - x) - Math.abs((b[0] + b[1]) / 2 - x))[0] || null;
const width = (r) => (r ? r[1] - r[0] + 1 : 0);
/** First and last rows with any body in them. */
export function extent(m) {
  let top = -1, bottom = -1;
  for (let y = 0; y < m.h; y++) { if (runs(m, y).length) { if (top < 0) top = y; bottom = y; } }
  return { top, bottom, height: bottom - top + 1 };
}
const lerp = (a, b, t) => a + (b - a) * t;
const P = (lm, i) => lm[i], mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Measure a front photo.
 *   mask  { w, h, data }  1 where the person is
 *   lm    landmarks in mask pixels: [{ x, y }] by MediaPipe number
 *   lv    levelsFrom(head)
 * Returns { ok, why, top, bottom, lines, frac }. A line is { x0, y0, x1, y1 } across the body at one level;
 * frac is each width as a share of body height.
 */
export function measureFront(mask, lm, lv) {
  const e = extent(mask);
  if (e.top < 0 || e.height < mask.h * 0.35) return { ok: false, why: "The whole body needs to be in the picture, head to feet." };
  const sh = mid(P(lm, LM.shL), P(lm, LM.shR)), hip = mid(P(lm, LM.hipL), P(lm, LM.hipR)), trunk = hip.y - sh.y;
  if (!(trunk > e.height * 0.15)) return { ok: false, why: "Could not find your shoulders and hips. Stand facing the camera." };
  const cx = (sh.x + hip.x) / 2, H = e.height, lines = {}, notes = [];
  const row = (t) => sh.y + trunk * t;
  const central = (y) => { const rs = runs(mask, y); return holding(rs, cx) || nearest(rs, cx); };
  const line = (r, y) => ({ x0: r[0], y0: Math.round(y), x1: r[1], y1: Math.round(y) });
  // Shoulders: the widest row around the top of the arms.
  { let best = null, by = 0; for (let y = row(lv.shoulders - 0.06); y <= row(lv.shoulders + 0.08); y++) { const r = central(y); if (r && (!best || width(r) > width(best))) { best = r; by = y; } } if (best) lines.shoulders = line(best, by); }
  // The armpit: the first row below the shoulders where the arms hang clear of the body. It tells us how wide the torso is.
  // (Measured to the nearer edge: one arm can come clear a row before the other.)
  let pit = null;
  for (let y = row(lv.shoulders + 0.05); y <= row(0.75); y++) { const rs = runs(mask, y), c = holding(rs, cx); if (c && rs.length >= 2 && lines.shoulders && width(c) < width([lines.shoulders.x0, lines.shoulders.x1]) * 0.86) { pit = { y, half: Math.min(cx - c[0], c[1] - cx) }; break; } }
  // Chest: above the armpit on most people, so the arms are part of the outline there. Cut them off at the torso's edge.
  { const y = row(lv.chest), r = central(y);
    if (r) { const lim = pit ? pit.half + H * 0.007 : Infinity; lines.chest = line([Math.max(r[0], Math.round(cx - lim)), Math.min(r[1], Math.round(cx + lim))], y); if (!pit) notes.push("arms"); } }
  // Waist: the narrowest row between the ribs and the hips.
  { let best = null, by = 0; for (let y = row(0.5); y <= row(0.82); y++) { const r = central(y); if (r && (!best || width(r) < width(best))) { best = r; by = y; } } if (best) lines.waist = line(best, by); }
  // Hips: the widest row around the hip joints.
  { let best = null, by = 0; for (let y = row(0.95); y <= row(1.2); y++) { const r = central(y); if (r && (!best || width(r) > width(best))) { best = r; by = y; } } if (best) lines.hips = line(best, by); }
  // The neck is left to the tape: its width changes too fast with height for a photo to place it.
  if (lines.waist && lines.hips && width([lines.waist.x0, lines.waist.x1]) > width([lines.hips.x0, lines.hips.x1]) * 1.25) notes.push("arms");
  // Legs: each leg on its own. Where the thighs touch, split the row down the middle.
  const leg = (hipP, kneeP, ankleP) => {
    const out = {};
    { const y = lerp(hipP.y, kneeP.y, lv.thigh), x = lerp(hipP.x, kneeP.x, lv.thigh), rs = runs(mask, y); let r = holding(rs, x) || nearest(rs, x);
      if (r) { const other = x < cx ? r[1] > cx + (cx - r[0]) * 0.35 : r[0] < cx - (r[1] - cx) * 0.35; if (other) r = x < cx ? [r[0], Math.round(cx)] : [Math.round(cx), r[1]]; out.thigh = line(r, y); } }
    { let best = null, by = 0; for (let t = 0.12; t <= 0.5; t += 0.02) { const y = lerp(kneeP.y, ankleP.y, t), x = lerp(kneeP.x, ankleP.x, t), rs = runs(mask, y), r = holding(rs, x) || nearest(rs, x); if (r && width(r) < H * 0.14 && (!best || width(r) > width(best))) { best = r; by = y; } } if (best) out.calf = line(best, by); }
    return out;
  };
  const legs = [leg(P(lm, LM.hipL), P(lm, LM.knL), P(lm, LM.anL)), leg(P(lm, LM.hipR), P(lm, LM.knR), P(lm, LM.anR))];
  // Arms: across the arm, square to it, so it does not matter how far out they are held.
  const across = (a, b, t) => {
    const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, lim = H * 0.09;
    const walk = (s) => { let k = 0; while (k < lim && at(mask, Math.round(x + nx * s * (k + 1)), Math.round(y + ny * s * (k + 1)))) k++; return k; };
    if (!at(mask, Math.round(x), Math.round(y))) return null;
    let p = walk(1), q = walk(-1);
    // one side ran on into the body: the arm is against it. Mirror the free side.
    if (p >= lim - 1 || p > q * 1.7) p = q; else if (q >= lim - 1 || q > p * 1.7) q = p;
    return { x0: x - nx * q, y0: y - ny * q, x1: x + nx * p, y1: y + ny * p };
  };
  const arms = [[LM.shL, LM.elL, LM.wrL], [LM.shR, LM.elR, LM.wrR]].map(([s, el, w]) => ({ arm: across(P(lm, s), P(lm, el), lv.arm), forearm: across(P(lm, el), P(lm, w), lv.forearm) }));
  lines.thigh = legs.map((l) => l.thigh).filter(Boolean); lines.calf = legs.map((l) => l.calf).filter(Boolean);
  lines.arm = arms.map((a) => a.arm).filter(Boolean); lines.forearm = arms.map((a) => a.forearm).filter(Boolean);
  return { ok: !!(lines.shoulders && lines.waist && lines.hips), why: "", top: e.top, bottom: e.bottom, lines, notes, frac: fractions(lines, H) };
}

const len = (l) => Math.hypot(l.x1 - l.x0, l.y1 - l.y0) + 1;
/** Each measured line as a share of body height. Paired lines (two legs, two arms) are averaged. */
export function fractions(lines, H) {
  const out = {};
  for (const [k, v] of Object.entries(lines)) {
    if (Array.isArray(v)) { if (v.length) out[k] = v.reduce((n, l) => n + len(l), 0) / v.length / H; }
    else if (v) out[k] = len(v) / H;
  }
  return out;
}

/**
 * Measure a side photo: how deep the body is, front to back, at the trunk and leg levels.
 * The levels are placed by height, using the same shares of the body as the front photo's.
 *   at    { shoulders, chest, waist, hips, neck, thigh, calf }: each level as a share of height from the top (0..1)
 */
export function measureSide(mask, shares) {
  const e = extent(mask);
  if (e.top < 0 || e.height < mask.h * 0.35) return { ok: false, why: "The whole body needs to be in the picture, head to feet." };
  const lines = {};
  for (const k of ["neck", "chest", "waist", "hips", "thigh", "calf"]) {
    if (shares[k] == null) continue;
    const y = Math.round(e.top + shares[k] * e.height), rs = runs(mask, y);
    if (rs.length) lines[k] = { x0: rs[0][0], y0: y, x1: rs[rs.length - 1][1], y1: y };
  }
  return { ok: !!(lines.waist && lines.hips), why: "", top: e.top, bottom: e.bottom, lines, frac: fractions(lines, e.height) };
}
/** The height of each level in a measured front photo, as a share of body height from the top: what measureSide needs. */
export function sharesOf(front) {
  const H = front.bottom - front.top + 1, out = {};
  for (const [k, v] of Object.entries(front.lines)) { const l = Array.isArray(v) ? v[0] : v; if (l) out[k] = ((l.y0 + l.y1) / 2 - front.top) / H; }
  return out;
}

/** Shares of height into centimetres. */
export function toCm(frac, heightCm) { const o = {}; for (const [k, v] of Object.entries(frac || {})) o[k] = Math.round(v * heightCm * 10) / 10; return o; }
