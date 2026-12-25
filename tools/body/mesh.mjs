// Small mesh helpers for the body-model build: reading, welding, measuring, slicing, ray casting.
import fs from "node:fs";

/** Binary STL -> welded, indexed mesh. `conv` maps a source point to model space. */
export function readStl(file, conv) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(80);
  const pos = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12;
    for (let k = 0; k < 3; k++) {
      const p = conv(b.readFloatLE(o + k * 12), b.readFloatLE(o + k * 12 + 4), b.readFloatLE(o + k * 12 + 8));
      pos[i * 9 + k * 3] = p[0]; pos[i * 9 + k * 3 + 1] = p[1]; pos[i * 9 + k * 3 + 2] = p[2];
    }
  }
  const idx = new Uint32Array(n * 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  return weld({ pos, idx });
}

/** Merge vertices that sit on the same spot (to a hundredth of a millimetre) and drop collapsed triangles. */
export function weld({ pos, idx }) {
  const map = new Map(), remap = new Uint32Array(pos.length / 3), out = [];
  const Q = 1e5;
  for (let i = 0; i < pos.length / 3; i++) {
    const x = Math.round(pos[i * 3] * Q), y = Math.round(pos[i * 3 + 1] * Q), z = Math.round(pos[i * 3 + 2] * Q);
    const key = x + "," + y + "," + z;
    let j = map.get(key);
    if (j === undefined) { j = out.length / 3; map.set(key, j); out.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
    remap[i] = j;
  }
  const tri = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]];
    if (a !== b && b !== c && a !== c) tri.push(a, b, c);
  }
  return { pos: new Float32Array(out), idx: new Uint32Array(tri) };
}

export function bounds(pos) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return { lo, hi };
}

export function area({ pos, idx }) {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return s;
}

/** Signed volume of a closed mesh, in cubic metres. */
export function volume({ pos, idx }) {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    s += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return s / 6;
}

/** Smooth vertex normals, weighted by triangle area. */
export function normals({ pos, idx }) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

/** Join meshes into one. */
export function join(meshes) {
  let nv = 0, ni = 0;
  for (const m of meshes) { nv += m.pos.length; ni += m.idx.length; }
  const pos = new Float32Array(nv), idx = new Uint32Array(ni);
  let pv = 0, pi = 0;
  for (const m of meshes) { pos.set(m.pos, pv); for (let i = 0; i < m.idx.length; i++) idx[pi + i] = m.idx[i] + pv / 3; pv += m.pos.length; pi += m.idx.length; }
  return { pos, idx };
}

export function mirrorX({ pos, idx }) {
  const p = new Float32Array(pos), t = new Uint32Array(idx.length);
  for (let i = 0; i < p.length; i += 3) p[i] = -p[i];
  for (let i = 0; i < idx.length; i += 3) { t[i] = idx[i]; t[i + 1] = idx[i + 2]; t[i + 2] = idx[i + 1]; }
  return { pos: p, idx: t };
}

/** Keep only the pieces of a mesh that are big enough (drops loose inner surfaces). `keep(piece)` decides. */
export function pieces({ pos, idx }) {
  const nv = pos.length / 3, parent = new Int32Array(nv);
  for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let i = 0; i < idx.length; i += 3) { const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2]); parent[b] = a; parent[c] = a; }
  const by = new Map();
  for (let i = 0; i < idx.length; i += 3) { const r = find(idx[i]); if (!by.has(r)) by.set(r, []); by.get(r).push(idx[i], idx[i + 1], idx[i + 2]); }
  return [...by.values()].map((t) => compact({ pos, idx: new Uint32Array(t) }));
}

export function compact({ pos, idx }) {
  const map = new Int32Array(pos.length / 3).fill(-1), out = [], t = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) { let j = map[idx[i]]; if (j < 0) { j = out.length / 3; map[idx[i]] = j; out.push(pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]); } t[i] = j; }
  return { pos: new Float32Array(out), idx: t };
}

// ------------------------------------------------------------------ slices
/** Cut a mesh with the plane y = h. Returns closed loops as arrays of [x, z]. */
export function slice({ pos, idx }, h) {
  const segs = [];
  for (let i = 0; i < idx.length; i += 3) {
    const pts = [];
    for (let e = 0; e < 3; e++) {
      const a = idx[i + e] * 3, b = idx[i + (e + 1) % 3] * 3, ya = pos[a + 1] - h, yb = pos[b + 1] - h;
      if ((ya < 0) !== (yb < 0)) { const t = ya / (ya - yb); pts.push([pos[a] + (pos[b] - pos[a]) * t, pos[a + 2] + (pos[b + 2] - pos[a + 2]) * t]); }
    }
    if (pts.length === 2) segs.push(pts);
  }
  // chain the segments into loops
  const key = (p) => Math.round(p[0] * 2e4) + "," + Math.round(p[1] * 2e4);
  const ends = new Map();
  segs.forEach((s, i) => { for (const e of [0, 1]) { const k = key(s[e]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); } });
  const used = new Uint8Array(segs.length), loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const loop = [segs[i][0]]; let cur = i, end = 1; used[i] = 1;
    for (;;) {
      const p = segs[cur][end]; loop.push(p);
      const next = (ends.get(key(p)) || []).find(([j]) => !used[j]);
      if (!next) break;
      cur = next[0]; end = 1 - next[1]; used[cur] = 1;
    }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}

/** Convex hull of 2D points (the path a tape measure takes), with its length. */
export function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.slice().reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  const h = lower.slice(0, -1).concat(upper.slice(0, -1));
  let len = 0;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; len += Math.hypot(a[0] - b[0], a[1] - b[1]); }
  return { points: h, length: len };
}

/** Width, depth, centre and tape length of a set of loops. */
export function ring(loops) {
  const pts = loops.flat();
  if (!pts.length) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return { w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, girth: hull(pts).length };
}

// ------------------------------------------------------------------ rays
/** A bounding-volume tree over triangles, for "does anything block this ray within reach". */
export class Bvh {
  constructor({ pos, idx }) {
    const nt = idx.length / 3;
    this.pos = pos; this.idx = idx;
    const cen = new Float32Array(nt * 3), tb = new Float32Array(nt * 6);
    for (let t = 0; t < nt; t++) {
      for (let k = 0; k < 3; k++) {
        const a = pos[idx[t * 3] * 3 + k], b = pos[idx[t * 3 + 1] * 3 + k], c = pos[idx[t * 3 + 2] * 3 + k];
        tb[t * 6 + k] = Math.min(a, b, c); tb[t * 6 + 3 + k] = Math.max(a, b, c); cen[t * 3 + k] = (a + b + c) / 3;
      }
    }
    const order = new Uint32Array(nt); for (let i = 0; i < nt; i++) order[i] = i;
    const nodes = [];   // [lo x3, hi x3, left|first, right|count, leaf]
    const build = (s, e) => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = s; i < e; i++) { const t = order[i]; for (let k = 0; k < 3; k++) { if (tb[t * 6 + k] < lo[k]) lo[k] = tb[t * 6 + k]; if (tb[t * 6 + 3 + k] > hi[k]) hi[k] = tb[t * 6 + 3 + k]; } }
      const id = nodes.length; nodes.push(null);
      if (e - s <= 6) { nodes[id] = [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], s, e - s, 1]; return id; }
      let ax = 0; if (hi[1] - lo[1] > hi[ax] - lo[ax]) ax = 1; if (hi[2] - lo[2] > hi[ax] - lo[ax]) ax = 2;
      const sub = Array.from(order.subarray(s, e)).sort((a, b) => cen[a * 3 + ax] - cen[b * 3 + ax]);
      order.set(sub, s);
      const m = (s + e) >> 1, l = build(s, m), r = build(m, e);
      nodes[id] = [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], l, r, 0];
      return id;
    };
    build(0, nt);
    this.n = new Float32Array(nodes.length * 6); this.c = new Int32Array(nodes.length * 3);
    nodes.forEach((nd, i) => { for (let k = 0; k < 6; k++) this.n[i * 6 + k] = nd[k]; this.c[i * 3] = nd[6]; this.c[i * 3 + 1] = nd[7]; this.c[i * 3 + 2] = nd[8]; });
    this.order = order; this.stack = new Int32Array(128);
  }
  /** True when the ray from o along unit d hits a triangle closer than tmax. */
  blocked(ox, oy, oz, dx, dy, dz, tmax) { return this.cast(ox, oy, oz, dx, dy, dz, tmax, true) < Infinity; }
  /** Distance to the first thing the ray hits, or Infinity. */
  nearest(ox, oy, oz, dx, dy, dz, tmax = Infinity) { return this.cast(ox, oy, oz, dx, dy, dz, tmax, false); }
  cast(ox, oy, oz, dx, dy, dz, tmax, any) {
    const { n, c, order, pos, idx, stack } = this;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let sp = 0, best = Infinity; stack[sp++] = 0;
    while (sp) {
      const i = stack[--sp], b = i * 6;
      let t0 = (n[b] - ox) * ix, t1 = (n[b + 3] - ox) * ix; if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      let u0 = (n[b + 1] - oy) * iy, u1 = (n[b + 4] - oy) * iy; if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
      u0 = (n[b + 2] - oz) * iz; u1 = (n[b + 5] - oz) * iz; if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
      if (t1 < 0 || t0 > t1 || t0 > tmax) continue;
      if (c[i * 3 + 2]) {
        const s = c[i * 3], e = s + c[i * 3 + 1];
        for (let k = s; k < e; k++) {
          const t = order[k] * 3, a = idx[t] * 3, bb = idx[t + 1] * 3, cc = idx[t + 2] * 3;
          const e1x = pos[bb] - pos[a], e1y = pos[bb + 1] - pos[a + 1], e1z = pos[bb + 2] - pos[a + 2];
          const e2x = pos[cc] - pos[a], e2y = pos[cc + 1] - pos[a + 1], e2z = pos[cc + 2] - pos[a + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det, sx = ox - pos[a], sy = oy - pos[a + 1], sz = oz - pos[a + 2];
          const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
          const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (tt > 1e-5 && tt < tmax) { if (any) return tt; tmax = tt; best = tt; }
        }
      } else { stack[sp++] = c[i * 3]; stack[sp++] = c[i * 3 + 1]; }
    }
    return best;
  }
}

/** How open each vertex is to the light around it: 1 in the open, lower in folds and under neighbours. */
export function openness(mesh, nrm, bvh, { rays = 40, reach = 0.07 } = {}) {
  const nv = mesh.pos.length / 3, out = new Float32Array(nv);
  // fixed set of directions on the hemisphere around +z, cosine weighted
  const dirs = [];
  for (let i = 0; i < rays; i++) { const u = (i + 0.5) / rays, v = (i * 0.6180339887) % 1; const r = Math.sqrt(u), th = 2 * Math.PI * v; dirs.push([r * Math.cos(th), r * Math.sin(th), Math.sqrt(1 - u)]); }
  for (let i = 0; i < nv; i++) {
    const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    // a frame around the normal
    let tx, ty, tz;
    if (Math.abs(nx) < 0.9) { tx = 0; ty = -nz; tz = ny; } else { tx = -nz; ty = 0; tz = nx; }
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const ox = mesh.pos[i * 3] + nx * 0.0012, oy = mesh.pos[i * 3 + 1] + ny * 0.0012, oz = mesh.pos[i * 3 + 2] + nz * 0.0012;
    let hit = 0;
    for (const d of dirs) {
      const dx = tx * d[0] + bx * d[1] + nx * d[2], dy = ty * d[0] + by * d[1] + ny * d[2], dz = tz * d[0] + bz * d[1] + nz * d[2];
      if (bvh.blocked(ox, oy, oz, dx || 1e-9, dy || 1e-9, dz || 1e-9, reach)) hit++;
    }
    out[i] = 1 - hit / rays;
  }
  return out;
}

// ------------------------------------------------------------------ a drawing of the body, as a far-off camera sees it
/**
 * The skin as a filled outline, with the joints a pose detector would report. Used to measure the model the same
 * way a photo is measured (so the two can be compared), and by the tests.
 *   mesh { pos, idx } · axes { arm: [shoulder, elbow, wrist, ...], leg: [hip, knee, ankle, ...] } for the body's right (-x)
 *   view "front" or "side" · px body height in pixels
 */
export function silhouette(mesh, axes, height, view = "front", px = 1000) {
  const { pos, idx } = mesh, s = px / height, pad = 40;
  const w = Math.round(0.9 * s) + pad * 2, h = px + pad * 2, data = new Uint8Array(w * h);
  const X = (i) => (view === "front" ? pos[i * 3] : pos[i * 3 + 2]) * s + w / 2, Y = (i) => (height - pos[i * 3 + 1]) * s + pad;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2], ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const qx = x + 0.5, qy = y + 0.5;
      const w0 = ((bx - ax) * (qy - ay) - (by - ay) * (qx - ax)) / area, w1 = ((cx - bx) * (qy - by) - (cy - by) * (qx - bx)) / area, w2 = 1 - w0 - w1;
      if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) data[y * w + x] = 1;
    }
  }
  // MediaPipe's numbering. The stored joints are the body's right: on a picture of someone facing you, that is the left side.
  const lm = [], joint = (p, side) => ({ x: p[0] * side * s + w / 2, y: (height - p[1]) * s + pad }), A = axes.arm, L = axes.leg;
  [[12, A[0], 1], [11, A[0], -1], [14, A[1], 1], [13, A[1], -1], [16, A[2], 1], [15, A[2], -1], [24, L[0], 1], [23, L[0], -1], [26, L[1], 1], [25, L[1], -1], [28, L[2], 1], [27, L[2], -1]].forEach(([i, p, side]) => { lm[i] = joint(p, side); });
  return { mask: { w, h, data }, lm };
}
