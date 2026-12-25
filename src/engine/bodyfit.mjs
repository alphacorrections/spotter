// Fits the reference body to a person: turns measurements into how much wider or deeper each part of
// the model should be, then moves the model's points. Pure functions.
//
// The model is one adult male reference body. Fitting changes its proportions (how wide the shoulders,
// waist, hips and limbs are for its height). It cannot know what is muscle and what is fat.

export const RINGS = ["neck", "shoulders", "chest", "waist", "hips", "thigh", "calf", "arm", "forearm"];
// With only a body weight to go on, weight shows up more at the waist than at the shoulders or calves.
const WEIGHT_SHARE = { neck: 0.6, shoulders: 0.6, chest: 0.9, waist: 1.25, hips: 1.0, thigh: 0.9, calf: 0.6, arm: 0.8, forearm: 0.5 };
const LO = 0.72, HI = 1.5;
const clamp = (v) => Math.max(LO, Math.min(HI, v));
const DENSITY = 1.04;   // kg per litre, a typical whole-body figure

/**
 * Scale factors for each ring of the body: { ring: [across, front-to-back] }, 1 = the reference body.
 *   ref    the model's own numbers (atlas.head.rings and atlas.head.ref), in metres
 *   me     { heightCm, weightKg, tape: { waist: cm, ... }, scan: { w: { waist: share of height, ... }, d: { ... } } }
 *          A photo scan is compared with the model's own outline measured the same way (ref.photo), so it needs no units.
 * Also returns `from`: where each ring's number came from (scan, tape, weight, guess or none). With both a scan
 * and a tape for a ring, `from` is "scan": the tape sets its size and the photo its shape.
 */
export function scalesFor(ref, me = {}) {
  const Hr = ref.ref.height * 100, Wr = ref.ref.litres * DENSITY, H = me.heightCm || null, out = {}, from = {};
  const tape = me.tape || {}, sw = (me.scan && me.scan.w) || {}, sd = (me.scan && me.scan.d) || {};
  // Everything is compared at equal height, because the model is drawn at one size.
  const rel = (cm, refM) => (cm / (H || Hr)) / ((refM * 100) / Hr);
  const base = H && me.weightKg ? Math.sqrt((me.weightKg / H ** 3) / (Wr / Hr ** 3)) : null;
  const known = [];
  for (const k of RINGS) {
    const r = ref.rings[k];
    const pw = ref.photo && ref.photo.w[k], pd = ref.photo && ref.photo.d[k];
    if (sw[k] && pw) {
      let sx = sw[k] / pw, sz = sd[k] && pd ? sd[k] / pd : null;
      if (tape[k]) {
        // A tape is the better measurement of size, so it sets how big the ring is. The photo sets its shape:
        // how wide it is for how deep. A photo that disagrees wildly with the tape is not believed.
        const g = rel(tape[k], r.girth), z = sz == null ? Math.max(0.01, 2 * g - sx) : sz, shape = Math.max(0.78, Math.min(1.28, sx / z));
        sx = (g * 2 * shape) / (1 + shape); sz = (g * 2) / (1 + shape);
      } else if (sz == null) sz = Math.pow(sx, 0.9);
      out[k] = [clamp(sx), clamp(sz)]; from[k] = "scan"; known.push((sx + sz) / 2);
    } else if (tape[k]) { const g = rel(tape[k], r.girth); out[k] = [clamp(g), clamp(g)]; from[k] = "tape"; known.push(g); }
  }
  // Rings nobody measured follow body weight if we have it, otherwise half of whatever the measured ones show.
  const drift = known.length ? known.reduce((a, b) => a + b, 0) / known.length - 1 : 0;
  for (const k of RINGS) {
    if (out[k]) continue;
    const s = base != null ? 1 + (base - 1) * WEIGHT_SHARE[k] : 1 + drift * 0.5;
    out[k] = [clamp(s), clamp(s)]; from[k] = base != null ? "weight" : known.length ? "guess" : "none";
  }
  return { scales: out, from };
}

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Piecewise curve through [position, value] stops, eased between them. */
function curve(stops, x) {
  if (x <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (x <= stops[i][0]) { const t = smooth(stops[i - 1][0], stops[i][0], x); return mix(stops[i - 1][1], stops[i][1], t); }
  return stops[stops.length - 1][1];
}

/**
 * Move the model's points to match a set of ring scales.
 *   atlas   from parseAtlas(): { head, pos, na, gid, chain, groups }
 *   scales  from scalesFor()
 * Returns { pos, na } as new arrays the same shape as the atlas's.
 */
export function fit(atlas, scales) {
  const { head, gid, chain } = atlas, src = atlas.pos, nsrc = atlas.na, n = gid.length;
  const pos = new Float32Array(src.length), na = new Int8Array(nsrc);
  const R = head.rings, S = scales, layerOf = new Uint8Array(256);
  for (const g of head.groups) layerOf[g.id] = g.layer;
  // How much of the change each kind of tissue takes: skin and muscle all of it, organs some, bone least.
  const SHARE = [1, 1, 0.5, 0.6], LIMB_SHARE = [1, 1, 0.25, 0.5];
  const headY = R.neck.y + 0.075, topY = head.ref.height;
  // The trunk, read downward from the head: [height, across, depth, centre z]
  const trunk = [[0, S.hips[0], S.hips[1], R.hips.cz], [R.hips.y, S.hips[0], S.hips[1], R.hips.cz], [R.waist.y, S.waist[0], S.waist[1], R.waist.cz], [R.chest.y, S.chest[0], S.chest[1], R.chest.cz],
    [R.shoulders.y, S.shoulders[0], S.shoulders[0] * 0.5 + S.chest[1] * 0.5, R.shoulders.cz], [R.neck.y, S.neck[0], S.neck[1], R.neck.cz], [headY, 1, 1, R.neck.cz], [topY + 0.1, 1, 1, R.neck.cz]];
  const col = (i) => trunk.map((t) => [t[0], t[i]]);
  const TX = col(1), TZ = col(2), TC = col(3);
  // Growing wider, bone and organs take only part of the change. Getting narrower they follow in full, or they would poke through.
  const part = (v, share) => (v < 1 ? v : 1 + (v - 1) * share);
  const T = (x, y, z, share, o) => { const sx = part(curve(TX, y), share), sz = part(curve(TZ, y), share), cz = curve(TC, y); o[0] = x * sx; o[1] = y; o[2] = cz + (z - cz) * sz; o[3] = sx; o[4] = sz; };
  const iso = (k) => Math.sqrt(S[k][0] * S[k][1]);
  const arm = head.axes.arm, leg = head.axes.leg;
  const ringU = (line, y) => { for (let i = 0; i + 1 < line.length; i++) if (y <= line[i][1] && y >= line[i + 1][1]) return i + (line[i][1] - y) / (line[i][1] - line[i + 1][1]); return 0; };
  const uArm = ringU(arm, R.arm.y), uFore = ringU(arm, R.forearm.y), uThigh = ringU(leg, R.thigh.y), uCalf = ringU(leg, R.calf.y);
  const armR = [[0, iso("arm")], [uArm, iso("arm")], [1, Math.pow(iso("arm") * iso("forearm"), 0.35)], [uFore, iso("forearm")], [2, 1 + (iso("forearm") - 1) * 0.3], [2.25, 1]];
  const legR = [[0, iso("thigh")], [uThigh, iso("thigh")], [1, Math.pow(iso("thigh") * iso("calf"), 0.3)], [uCalf, iso("calf")], [2, 1 + (iso("calf") - 1) * 0.3], [2.2, 1]];
  const o = new Float32Array(5), j = new Float32Array(5);
  // closest point on a 4-point line; returns position along it (0..3) and writes the point to c
  const c = new Float32Array(3);
  const along = (line, x, y, z) => {
    let best = Infinity, bu = 0;
    for (let i = 0; i < 3; i++) {
      const a = line[i], b = line[i + 1], abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      let t = ((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / (abx * abx + aby * aby + abz * abz);
      t = Math.max(0, Math.min(1, t));
      const px = a[0] + abx * t, py = a[1] + aby * t, pz = a[2] + abz * t, d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
      if (d < best) { best = d; bu = i + t; c[0] = px; c[1] = py; c[2] = pz; }
    }
    return bu;
  };
  // Bones in the trunk take less of the change than the flesh does, except close to the shoulder and hip joints,
  // where they have to follow in full or the limbs would come away from their sockets.
  const J = [arm[0], leg[0]];
  const boneShare = (x, y, z) => {
    let d = Infinity; for (const q of J) d = Math.min(d, Math.hypot(Math.abs(x) + q[0], y - q[1], z - q[2]));
    return mix(1, SHARE[2], smooth(0.05, 0.17, d));
  };
  for (let i = 0; i < n; i++) {
    const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2], layer = layerOf[gid[i]], ch = chain[i];
    T(x, y, z, layer === 2 ? boneShare(x, y, z) : SHARE[layer], o);
    let fx = o[0], fy = o[1], fz = o[2];
    if (ch === 1 || ch === 2) {
      const side = x > 0 ? -1 : 1, line = ch === 1 ? arm : leg, stops = ch === 1 ? armR : legR;   // the stored lines are the body's right (-x)
      const u = along(line, x * side, y, z), r = 1 + (curve(stops, u) - 1) * LIMB_SHARE[layer];
      // the whole limb rides on its joint, which the trunk moved (skin, muscle and bone alike, or they would part)
      T(line[0][0], line[0][1], line[0][2], 1, j);
      const dx = (j[0] - line[0][0]) * side, dz = j[2] - line[0][2];
      const lx = (c[0] + (x * side - c[0]) * r) * side + dx, ly = c[1] + (y - c[1]) * r, lz = c[2] + (z - c[2]) * r + dz;
      const w = ch === 1 ? smooth(0.02, 0.5, u) : smooth(0.04, 0.3, u);
      fx = mix(fx, lx, w); fy = mix(fy, ly, w); fz = mix(fz, lz, w);
    } else if (o[3] !== 1 || o[4] !== 1) {
      // stretched across more than front-to-back (or the other way): lean the normals to match
      const nx = nsrc[i * 4] / o[3], ny = nsrc[i * 4 + 1], nz = nsrc[i * 4 + 2] / o[4], l = Math.hypot(nx, ny, nz) || 1;
      na[i * 4] = Math.round((nx / l) * 127); na[i * 4 + 1] = Math.round((ny / l) * 127); na[i * 4 + 2] = Math.round((nz / l) * 127);
    }
    pos[i * 3] = fx; pos[i * 3 + 1] = fy; pos[i * 3 + 2] = fz;
  }
  return { pos, na };
}

/** True when every scale is 1: nothing to fit. */
export const isReference = (scales) => RINGS.every((k) => Math.abs(scales[k][0] - 1) < 0.004 && Math.abs(scales[k][1] - 1) < 0.004);

export const CM_PER_IN = 2.54;
/** The reference body's own tape measurements in cm, for showing next to the user's. */
export function referenceTape(ref) { const o = {}; for (const k of RINGS) o[k] = Math.round(ref.rings[k].girth * 1000) / 10; return o; }
