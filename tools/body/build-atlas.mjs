// Builds the body model the app draws: assets/body/atlas-1.bin.
// Source meshes are BodyParts3D (see tools/body/README.md for where they come from and the credit they need).
//   node tools/body/build-atlas.mjs --src <human-atlas models dir> --stl <BodyParts3D 3.0 stl dir> --modules <dir with node_modules/meshoptimizer> [--stats]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GROUPS, FROM_V3, groupOf, norm } from "./groups.mjs";
import { readStl, weld, bounds, area, volume, normals, join, mirrorX, pieces, compact, slice, ring, Bvh, openness, silhouette } from "./mesh.mjs";
import { levelsFrom, measureFront, measureSide, sharesOf } from "../../src/engine/bodyscan.mjs";

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : d; };
const has = (n) => process.argv.includes("--" + n);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = arg("src"), STL = arg("stl"), OUT = arg("out", path.join(ROOT, "assets/body/atlas-1.bin"));
const req = createRequire(path.resolve(arg("modules", ROOT)) + "/");
const { MeshoptSimplifier, MeshoptEncoder } = await import(pathToFileURL(req.resolve("meshoptimizer")).href);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const G = new Map(GROUPS.map((g) => [g.key, g]));
const log = (...a) => console.log(...a);

// ---------------------------------------------------------------- 1. read the parts we want
const atlas = JSON.parse(fs.readFileSync(path.join(SRC, "atlas.json"), "utf8"));
const chunks = atlas.chunks.map((c, i) => fs.readFileSync(path.join(SRC, `body-${i}.bin`)));
// BodyParts3D is in millimetres with Z up. The 4.0 package was already turned into metres with Y up; do the same to 3.0.
const conv = (x, y, z) => [x * 0.001, z * 0.001 + 0.0781112, -y * 0.001 - 0.1];

function sideOf(b) {
  if (b.hi[0] <= 0.012 && b.lo[0] < -0.02) return "R";   // the body's right is -x
  if (b.lo[0] >= -0.012 && b.hi[0] > 0.02) return "L";
  return "M";
}
const parts = [];
for (const p of atlas.parts) {
  const g = groupOf(p.name);
  if (!g) continue;
  const b = chunks[p.chunk];
  const pos = new Float32Array(b.buffer.slice(b.byteOffset + p.positions, b.byteOffset + p.positions + p.vertexCount * 12));
  const idx = new Uint32Array(b.buffer.slice(b.byteOffset + p.indices, b.byteOffset + p.indices + p.indexCount * 4));
  parts.push({ name: p.name, group: g, mesh: weld({ pos, idx }), src: "4.0 " + p.id });
}
for (const [id, name] of FROM_V3) {
  const g = groupOf(name);
  if (!g) throw new Error("no group for " + name);
  parts.push({ name, group: g, mesh: readStl(path.join(STL, `FMA${id}.stl`), conv), src: "3.0 FMA" + id });
}
// On this body the band down the outside of the thigh also covers the side of the hip. Keep the thigh part so the side glutes show.
for (const p of parts) {
  if (!/iliotibial tract/i.test(p.name)) continue;
  const m = p.mesh, t = [];
  for (let i = 0; i < m.idx.length; i += 3) { const y = (m.pos[m.idx[i] * 3 + 1] + m.pos[m.idx[i + 1] * 3 + 1] + m.pos[m.idx[i + 2] * 3 + 1]) / 3; if (y < 0.845) t.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]); }
  p.mesh = compact({ pos: m.pos, idx: new Uint32Array(t) });
}
for (const p of parts) { p.b = bounds(p.mesh.pos); p.side = sideOf(p.b); p.area = area(p.mesh); }

// Bones, muscles and paired organs: keep the right half and mirror it. Midline parts stay whole.
const kept = parts.filter((p) => !(G.get(p.group).both && p.side === "L"));
for (const p of kept) p.half = G.get(p.group).both && p.side === "R";

// The lobes of each lung touch along their fissures, and two surfaces in the same place flicker when drawn.
// Draw each lobe a touch smaller about its own centre so the fissures show as fine gaps.
for (const p of kept) {
  if (!/lobe of .* lung/i.test(p.name)) continue;
  const q = p.mesh.pos, c = [0, 0, 0], n = q.length / 3;
  for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) c[k] += q[i + k] / n;
  for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) q[i + k] = c[k] + (q[i + k] - c[k]) * 0.965;
  p.b = bounds(q); p.area = area(p.mesh);
}
// The liver file carries loose inner surfaces (vessels). Keep the outside only.
for (const p of kept) {
  if (!/^(Liver|.* lobe of .* lung)$/.test(p.name)) continue;
  const ps = pieces(p.mesh).map((m) => ({ m, a: area(m) })).sort((a, b) => b.a - a.a);
  if (ps.length > 1) { log(`  ${p.name}: ${ps.length} pieces, keeping the largest (${Math.round((ps[0].a / p.area) * 100)}% of the surface)`); p.mesh = ps[0].m; p.area = ps[0].a; p.b = bounds(p.mesh.pos); }
}

// The skin comes as a thick shell: an outer and an inner surface joined at the openings. Keep the outside only.
// A point on the outside can see open air; a point on the inside can only see the other wall.
{
  const p = kept.find((x) => x.group === "skin"), m = p.mesh, open = openness(m, normals(m), new Bvh(m), { rays: 24, reach: 5 });
  const t = [];
  for (let i = 0; i < m.idx.length; i += 3) { const a = m.idx[i], b = m.idx[i + 1], c = m.idx[i + 2]; if ((open[a] > 0.03) + (open[b] > 0.03) + (open[c] > 0.03) >= 2) t.push(a, b, c); }
  const ps = pieces(compact({ pos: m.pos, idx: new Uint32Array(t) })).map((x) => ({ x, a: area(x) })).sort((a, b) => b.a - a.a);
  log(`  skin: outside is ${ps[0].x.idx.length / 3} of ${m.idx.length / 3} triangles, ${ps[0].a.toFixed(3)} m2 (${ps.length - 1} loose bits dropped)`);
  p.mesh = neutralShell(ps[0].x); p.area = area(p.mesh); p.b = bounds(p.mesh.pos);
}
// The shell is a plain mannequin: the reference body's groin detail is taken off and the surface smoothed over.
function neutralShell(m) {
  const P = m.pos, CUT = 0.83, inBox = (i) => Math.abs(P[i * 3]) < 0.05 && P[i * 3 + 1] > 0.772 && P[i * 3 + 1] < 0.878 && P[i * 3 + 2] > 0.02;
  // 1. the part that hangs free below the cut is its own piece: drop it
  const nv = P.length / 3, parent = new Int32Array(nv); for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const low = (t) => P[m.idx[t] * 3 + 1] < CUT && P[m.idx[t + 1] * 3 + 1] < CUT && P[m.idx[t + 2] * 3 + 1] < CUT;
  for (let t = 0; t < m.idx.length; t += 3) if (low(t)) { const a = find(m.idx[t]); parent[find(m.idx[t + 1])] = a; parent[find(m.idx[t + 2])] = a; }
  const box = new Map();
  for (let t = 0; t < m.idx.length; t += 3) if (low(t)) { const r = find(m.idx[t]); let b = box.get(r); if (!b) box.set(r, (b = [9, -9, 9])); for (let k = 0; k < 3; k++) { const i = m.idx[t + k]; b[0] = Math.min(b[0], P[i * 3 + 1]); b[1] = Math.max(b[1], Math.abs(P[i * 3])); } }
  const drop = new Set([...box.entries()].filter(([, b]) => b[1] < 0.04 && b[0] > 0.74).map(([r]) => r));
  const keep = [];
  for (let t = 0; t < m.idx.length; t += 3) if (!(low(t) && drop.has(find(m.idx[t])))) keep.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
  // 2. close the hole it leaves: find the open edges inside the box and fan them to their centre
  const edges = new Map();
  for (let t = 0; t < keep.length; t += 3) for (let e = 0; e < 3; e++) { const a = keep[t + e], b = keep[t + (e + 1) % 3]; edges.set(a + "," + b, [a, b]); }
  const open = [...edges.values()].filter(([a, b]) => !edges.has(b + "," + a) && inBox(a) && inBox(b));
  const pos = Array.from(P);
  if (open.length) {
    const c = [0, 0, 0]; for (const [a] of open) for (let k = 0; k < 3; k++) c[k] += P[a * 3 + k] / open.length;
    const ci = pos.length / 3; pos.push(c[0], c[1], c[2]);
    for (const [a, b] of open) keep.push(b, a, ci);
  }
  const out = { pos: new Float32Array(pos), idx: new Uint32Array(keep) }, Q = out.pos, n = Q.length / 3;
  // 3. lay a smooth surface over the front of the groin and press everything back to it.
  //    The surface is the front of the body seen from ahead, with the middle filled in from its surroundings.
  const tree = new Bvh(out), X0 = -0.075, Y0 = 0.72, STEP = 0.0025, NX = 61, NY = 73;
  const H = new Float32Array(NX * NY), fixed = new Uint8Array(NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = X0 + i * STEP, y = Y0 + j * STEP, t = tree.nearest(x, y, 1, 1e-9, 1e-9, -1, 2), z = t < Infinity ? 1 - t : -1;
    // unknown: the patch itself, and the open air between the tops of the thighs below it (so the surface bridges across, flush with the thighs)
    const inside = Math.abs(x) < 0.039 && ((y > 0.756 && y < 0.872) || (y <= 0.756 && z < 0.03));
    H[j * NX + i] = Math.max(z, 0.03); fixed[j * NX + i] = inside ? 0 : 1;
  }
  for (let it = 0; it < 5000; it++) for (let j = 0; j < NY; j++) for (let i = 1; i < NX - 1; i++) { const k = j * NX + i; if (!fixed[k]) H[k] = (H[k - 1] + H[k + 1] + H[j > 0 ? k - NX : k + NX] + H[j < NY - 1 ? k + NX : k - NX]) / 4; }
  const at = (x, y) => { const fx = Math.max(0, Math.min(NX - 1.001, (x - X0) / STEP)), fy = Math.max(0, Math.min(NY - 1.001, (y - Y0) / STEP)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j; return (H[j * NX + i] * (1 - u) + H[j * NX + i + 1] * u) * (1 - v) + (H[(j + 1) * NX + i] * (1 - u) + H[(j + 1) * NX + i + 1] * u) * v; };
  // 4. everything in the patch that faces forward and sits near the new surface goes onto it: bumps come down, creases fill in.
  //    Faces that end up edge-on or backwards were the sides of what was pressed flat; they go, and so do loose bits left behind.
  const snapped = new Uint8Array(n), facing = normals(out);
  let moved = 0;
  for (let i = 0; i < n; i++) { const x = Q[i * 3], y = Q[i * 3 + 1]; if (Math.abs(x) < 0.039 && y > 0.756 && y < 0.872 && (Q[i * 3 + 2] > at(x, y) || (Q[i * 3 + 2] > at(x, y) - 0.035 && facing[i * 3 + 2] > -0.25))) { Q[i * 3 + 2] = at(x, y); snapped[i] = 1; moved++; } }
  const tri = [];
  for (let t = 0; t < out.idx.length; t += 3) {
    const a = out.idx[t], b = out.idx[t + 1], c = out.idx[t + 2];
    // inside the patch, anything not on the new surface is what the surface replaces
    if ([a, b, c].some((i) => !snapped[i] && Math.abs(Q[i * 3]) < 0.039 && Q[i * 3 + 1] > 0.756 && Q[i * 3 + 1] < 0.872 && Q[i * 3 + 2] > -0.045)) continue;
    if (snapped[a] || snapped[b] || snapped[c]) {
      const ux = Q[b * 3] - Q[a * 3], uy = Q[b * 3 + 1] - Q[a * 3 + 1], uz = Q[b * 3 + 2] - Q[a * 3 + 2], vx = Q[c * 3] - Q[a * 3], vy = Q[c * 3 + 1] - Q[a * 3 + 1], vz = Q[c * 3 + 2] - Q[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
      if (l < 1e-12 || nz / l < 0.3) continue;
    }
    tri.push(a, b, c);
  }
  const whole = pieces(compact({ pos: Q, idx: new Uint32Array(tri) })).map((x) => ({ x, a: area(x) })).sort((p1, p2) => p2.a - p1.a);
  log(`  skin: shell made plain (${moved} points pressed onto a smooth surface, ${(out.idx.length - tri.length) / 3} folded faces and ${whole.length - 1} loose bits removed)`);
  return weld(whole[0].x);
}
function unused() {
  let out, mine = [];
  return weld(out);
}

if (has("stats")) {
  const rows = new Map();
  for (const p of kept) { const r = rows.get(p.group) || { n: 0, tris: 0, area: 0, names: new Set() }; r.n++; r.tris += p.mesh.idx.length / 3; r.area += p.area; r.names.add(norm(p.name)); rows.set(p.group, r); }
  let T = 0, target = 0;
  for (const g of GROUPS) {
    const r = rows.get(g.key);
    if (!r) { log(`${g.key.padEnd(12)} NOTHING MATCHED`); continue; }
    const t = Math.round(r.area * g.density);
    T += r.tris; target += Math.min(t, r.tris);
    log(`${g.key.padEnd(12)} parts ${String(r.n).padStart(3)}  tris ${String(r.tris).padStart(7)}  area ${r.area.toFixed(3)} m2  -> ${String(Math.min(t, r.tris)).padStart(6)}${g.both ? "  x2" : ""}   ${[...r.names].join(", ").slice(0, 150)}`);
  }
  log(`total source tris ${T}, stored target ${target}`);
  // which wanted names never matched
  const seen = new Set(kept.map((p) => norm(p.name)));
  process.exit(0);
}

// ---------------------------------------------------------------- 2. thin each part to an even density
function thin(mesh, want) {
  if (mesh.idx.length / 3 <= want * 1.05) return mesh;
  let best = mesh.idx;
  for (const err of [0.01, 0.04, 0.15, 1]) {
    const [out] = MeshoptSimplifier.simplify(mesh.idx, mesh.pos, 3, Math.max(12, want) * 3, err, ["Prune"]);
    best = out;
    if (out.length / 3 <= want * 1.2) break;
  }
  return compact({ pos: mesh.pos, idx: best });
}
for (const p of kept) {
  const g = G.get(p.group);
  p.thin = thin(p.mesh, Math.max(28, Math.round(p.area * g.density)));
}

// ---------------------------------------------------------------- 3. landmarks: joints, limb lines, and the reference body's own measurements
const bone = (re, side = "R") => { const m = kept.filter((p) => re.test(norm(p.name)) && (p.side === side || side === "*")).map((p) => p.mesh); if (!m.length) throw new Error("no bone " + re); return join(m); };
function centroid(pos, pick) {
  let x = 0, y = 0, z = 0, n = 0;
  for (let i = 0; i < pos.length; i += 3) if (pick(pos[i], pos[i + 1], pos[i + 2])) { x += pos[i]; y += pos[i + 1]; z += pos[i + 2]; n++; }
  return [x / n, y / n, z / n];
}
const r4 = (v) => v.map((x) => Math.round(x * 1e4) / 1e4);
const humerus = bone(/^humerus$/), forearm = bone(/^(radius|ulna)$/), hand = bone(/phalanx of .*finger|metacarpal/), femur = bone(/^femur$/), tibia = bone(/^tibia$/), foot = bone(/^(calcaneus|talus)$/);
const bh = bounds(humerus.pos), bf = bounds(forearm.pos), bhd = bounds(hand.pos), bfe = bounds(femur.pos), bt = bounds(tibia.pos), bft = bounds(foot.pos);
const span = (b) => b.hi[1] - b.lo[1];
// The ball of the upper arm and of the thigh sit on the inner side at the top of the bone.
const shoulder = centroid(humerus.pos, (x, y) => y > bh.hi[1] - 0.045);
const elbow = centroid(humerus.pos, (x, y) => y < bh.lo[1] + 0.03);
const wrist = centroid(forearm.pos, (x, y) => y < bf.lo[1] + 0.025);
const fingertip = centroid(hand.pos, (x, y) => y < bhd.lo[1] + 0.02);
const hip = centroid(femur.pos, (x, y) => y > bfe.hi[1] - 0.05 && x > bfe.hi[0] - 0.05);
const knee = centroid(femur.pos, (x, y) => y < bfe.lo[1] + 0.03);
const ankle = centroid(tibia.pos, (x, y) => y < bt.lo[1] + 0.025);
const sole = [ankle[0], 0, ankle[2]];
const AXES = { arm: [shoulder, elbow, wrist, fingertip].map(r4), leg: [hip, knee, ankle, sole].map(r4) };

const skinPart = kept.find((p) => p.group === "skin"), skin = skinPart.mesh, sb = skinPart.b;
const HEIGHT = sb.hi[1] - sb.lo[1];
const central = (loops) => loops.filter((l) => { const r = ring([l]); return r.cx > -0.06 && r.cx < 0.06 && r.w > 0.1; });
const sideLoops = (loops, lo, hi) => loops.filter((l) => { const r = ring([l]); return r.cx < hi && r.cx > lo; });   // right side: negative x
const scan = (y0, y1, pick, score) => { let best = null; for (let y = y0; y <= y1 + 1e-9; y += 0.004) { const r = ring(pick(slice(skin, y))); if (r && (!best || score(r) > score(best))) best = Object.assign(r, { y }); } return best; };
// Where the legs part: the highest level at which the middle of the body is open air.
let crotch = hip[1];
for (let y = hip[1] + 0.02; y > knee[1]; y -= 0.004) { if (!central(slice(skin, y)).length) { crotch = y; break; } }
const c5 = bounds(bone(/^fifth cervical vertebra$/, "*").pos), l3 = bounds(bone(/^third lumbar vertebra$/, "*").pos), st = bounds(bone(/^body of sternum$/, "*").pos);
if (has("debug")) { log("joints", JSON.stringify(AXES), "crotch", crotch); for (let y = 1.5; y > 0.05; y -= 0.05) log(y.toFixed(2), slice(skin, y).map((l) => { const r = ring([l]); return `[n${l.length} cx ${r.cx.toFixed(3)} w ${r.w.toFixed(3)} d ${r.d.toFixed(3)} g ${r.girth.toFixed(3)}]`; }).join(" ")); }
// Chest height is above the armpit on this body, so the arms are part of the same outline. Cut them off where the armpit sits.
const pit = (() => {
  for (let y = shoulder[1] - 0.08; y > elbow[1]; y -= 0.004) {
    const ls = slice(skin, y), c = central(ls), a = ls.filter((l) => { const r = ring([l]); return r.cx < shoulder[0] - 0.01 && r.w > 0.05 && r.w < 0.16; });
    if (c.length && a.length && ring(c).w < 0.4) return { y, half: ring(c).w / 2 };
  }
  throw new Error("no armpit");
})();
const torsoOnly = (loops) => loops.map((l) => l.filter((p) => Math.abs(p[0]) <= pit.half + 0.012));
const RINGS = {
  neck: scan((c5.lo[1] + c5.hi[1]) / 2 - 0.012, (c5.lo[1] + c5.hi[1]) / 2 + 0.012, central, (r) => -r.girth),
  shoulders: scan(shoulder[1] - 0.06, shoulder[1] - 0.01, (l) => l, (r) => r.w),
  chest: scan(st.lo[1] + span(st) * 0.22, st.lo[1] + span(st) * 0.34, (l) => torsoOnly(central(l)), (r) => r.girth),
  waist: scan(l3.lo[1] - 0.05, l3.hi[1] + 0.06, central, (r) => -r.w),
  hips: scan(crotch + 0.01, hip[1] + 0.05, central, (r) => r.girth),
  thigh: scan(crotch - 0.05, crotch - 0.02, (l) => sideLoops(l, hip[0] - 0.08, -0.01), (r) => r.girth),
  calf: scan(ankle[1] + (knee[1] - ankle[1]) * 0.45, knee[1] - 0.05, (l) => sideLoops(l, hip[0] - 0.08, -0.01), (r) => r.girth),
  arm: scan(elbow[1] + (shoulder[1] - elbow[1]) * 0.15, elbow[1] + (shoulder[1] - elbow[1]) * 0.34, (l) => sideLoops(l, -1, shoulder[0] - 0.01), (r) => r.girth),
  forearm: scan(wrist[1] + (elbow[1] - wrist[1]) * 0.55, elbow[1] - 0.03, (l) => sideLoops(l, -1, elbow[0] + 0.05), (r) => r.girth),
};
for (const k of Object.keys(RINGS)) { const r = RINGS[k]; if (!r) throw new Error("could not measure " + k); for (const f of ["w", "d", "cx", "cz", "girth", "y"]) r[f] = Math.round(r[f] * 1e4) / 1e4; }
const VOL = Math.abs(volume(skin));
const REF = { height: Math.round(HEIGHT * 1e4) / 1e4, litres: Math.round(VOL * 1e4) / 10, crotch: Math.round(crotch * 1e4) / 1e4 };
log("reference body:", JSON.stringify(REF), "armpit", JSON.stringify(pit));
for (const [k, r] of Object.entries(RINGS)) log(`  ${k.padEnd(9)} y ${r.y.toFixed(3)}  width ${(r.w * 100).toFixed(1)} cm  depth ${(r.d * 100).toFixed(1)} cm  tape ${(r.girth * 100).toFixed(1)} cm`);
log("  joints", JSON.stringify(AXES));

// ---------------------------------------------------------------- 4. which limb each vertex rides on (for fitting the model to a person)
// 0 trunk and head · 1 arm · 2 leg. The side comes from the sign of x on the phone.
const CH = { T: 0, A: 1, L: 2 };
function segDist(p, a, b) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
  const c = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
  return { d: Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]), c };
}
function lineDist(p, line) { let best = null; for (let i = 0; i + 1 < line.length; i++) { const r = segDist(p, line[i], line[i + 1]); if (!best || r.d < best.d) best = r; } return best; }
// A point on the skin belongs to the bone it wraps: the nearest bone that its surface faces away from.
// (Nearest alone is not enough: the outside of the thigh is close to the hand that hangs beside it.)
function skinChains(mesh, nrm) {
  const pts = [[], [], []];
  for (const p of kept) {
    if (G.get(p.group).layer !== 2) continue;
    const c = chainOf(p), q = p.thin.pos;
    for (let i = 0; i < q.length; i += 3) { pts[c].push(q[i], q[i + 1], q[i + 2]); if (p.half) pts[c].push(-q[i], q[i + 1], q[i + 2]); }
  }
  const nv = mesh.pos.length / 3, out = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = mesh.pos[i * 3], y = mesh.pos[i * 3 + 1], z = mesh.pos[i * 3 + 2];
    let best = -1, bd = Infinity, any = 0, ad = Infinity;
    for (let c = 0; c < 3; c++) {
      const q = pts[c]; let d = Infinity, k = 0;
      for (let j = 0; j < q.length; j += 3) { const e = (x - q[j]) ** 2 + (y - q[j + 1]) ** 2 + (z - q[j + 2]) ** 2; if (e < d) { d = e; k = j; } }
      d = Math.sqrt(d);
      if (d < ad) { ad = d; any = c; }
      const away = (x - q[k]) * nrm[i * 3] + (y - q[k + 1]) * nrm[i * 3 + 1] + (z - q[k + 2]) * nrm[i * 3 + 2];
      if (away > -0.2 * d && d < bd) { bd = d; best = c; }
    }
    out[i] = best < 0 ? any : best;
  }
  // tidy stray points: each takes the label most of its neighbours have
  const nb = Array.from({ length: nv }, () => []);
  for (let t = 0; t < mesh.idx.length; t += 3) for (let e = 0; e < 3; e++) nb[mesh.idx[t + e]].push(mesh.idx[t + (e + 1) % 3], mesh.idx[t + (e + 2) % 3]);
  for (let it = 0; it < 3; it++) {
    const next = new Uint8Array(out);
    for (let i = 0; i < nv; i++) { const n = [0, 0, 0]; n[out[i]] += 1.5; for (const j of nb[i]) n[out[j]]++; next[i] = n[0] >= n[1] && n[0] >= n[2] ? 0 : n[1] >= n[2] ? 1 : 2; }
    out.set(next);
  }
  return out;
}
function chainOf(p) {
  const g = G.get(p.group);
  if (/linea alba/i.test(p.name)) return 0;
  if (g.chain === "X") return (p.b.lo[1] + p.b.hi[1]) / 2 > 0.4 ? 1 : 2;                       // hands hang at hip height, feet are on the floor
  if (g.chain === "V") return /brachial/i.test(p.name) ? 1 : /femoral|popliteal/i.test(p.name) ? 2 : 0;
  return CH[g.chain] ?? 0;
}

// ---------------------------------------------------------------- 5. shading: how open each point is to the light around it
for (const p of kept) p.nrm = normals(p.thin);
const full = (list) => join(list.flatMap((p) => (p.half ? [p.thin, mirrorX(p.thin)] : [p.thin])));
const byLayer = (l) => kept.filter((p) => G.get(p.group).layer === l);
const occluders = { 0: full(byLayer(0)), 1: full(byLayer(1).concat(byLayer(2))), 2: full(byLayer(2)), 3: full(byLayer(3)) };
const trees = {}; for (const k of Object.keys(occluders)) trees[k] = new Bvh(occluders[k]);
let t0 = Date.now();
for (const p of kept) p.ao = openness(p.thin, p.nrm, trees[G.get(p.group).layer], { rays: 48, reach: G.get(p.group).layer === 0 ? 0.12 : 0.06 });
log(`shading baked in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------- 6. pack
// Two sections: "whole" is drawn as it is, "half" is the body's right side and is mirrored on the phone.
const all = bounds(join(kept.map((p) => p.thin)).pos);
const LO = all.lo.map((v) => v - 0.002), SIZE = Math.max(...all.hi.map((v, k) => v - LO[k])) + 0.002;
function section(list) {
  list = list.slice().sort((a, b) => G.get(a.group).layer - G.get(b.group).layer || G.get(a.group).id - G.get(b.group).id);
  const layers = [], posS = [], nrmS = [], aoS = [], gidS = [], chS = [], idxS = [];
  let nv = 0, ni = 0;
  for (const layer of [0, 1, 2, 3]) {
    const ps = list.filter((p) => G.get(p.group).layer === layer);
    if (!ps.length) continue;
    // one mesh per layer, reordered so neighbouring triangles sit together (smaller file, faster drawing)
    let pos = [], nrm = [], ao = [], gid = [], ch = [], idx = [], base = 0;
    for (const p of ps) {
      const n = p.thin.pos.length / 3, chains = p.group === "skin" ? skinChains(p.thin, p.nrm) : null, c = chainOf(p);
      for (let i = 0; i < n; i++) { pos.push(p.thin.pos[i * 3], p.thin.pos[i * 3 + 1], p.thin.pos[i * 3 + 2]); nrm.push(p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]); ao.push(p.ao[i]); gid.push(G.get(p.group).id); ch.push(chains ? chains[i] : c); }
      for (let i = 0; i < p.thin.idx.length; i++) idx.push(p.thin.idx[i] + base);
      base += n;
    }
    const ix = new Uint32Array(idx), [remap, unique] = MeshoptEncoder.reorderMesh(ix, true, false);
    const P = new Float32Array(unique * 3), N = new Float32Array(unique * 3), A = new Float32Array(unique), Gd = new Uint8Array(unique), C = new Uint8Array(unique);
    for (let i = 0; i < remap.length; i++) { const j = remap[i]; if (j === 0xffffffff) continue; for (let k = 0; k < 3; k++) { P[j * 3 + k] = pos[i * 3 + k]; N[j * 3 + k] = nrm[i * 3 + k]; } A[j] = ao[i]; Gd[j] = gid[i]; C[j] = ch[i]; }
    layers.push([layer, ni, ix.length]);
    for (let i = 0; i < ix.length; i++) idxS.push(ix[i] + nv);
    posS.push(P); nrmS.push(N); aoS.push(A); gidS.push(Gd); chS.push(C);
    nv += unique; ni += ix.length;
  }
  const cat = (arrs, T) => { const o = new T(arrs.reduce((n, a) => n + a.length, 0)); let k = 0; for (const a of arrs) { o.set(a, k); k += a.length; } return o; };
  const P = cat(posS, Float32Array), N = cat(nrmS, Float32Array), A = cat(aoS, Float32Array);
  // positions: 16 bits a side, stored as the step from the vertex before
  const q = new Uint16Array(nv * 3), streams = [new Uint16Array(nv), new Uint16Array(nv), new Uint16Array(nv)];
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) q[i * 3 + k] = Math.round(((P[i * 3 + k] - LO[k]) / SIZE) * 65535);
  for (let k = 0; k < 3; k++) { let prev = 0; for (let i = 0; i < nv; i++) { streams[k][i] = (q[i * 3 + k] - prev) & 0xffff; prev = q[i * 3 + k]; } }
  const na = new Int8Array(nv * 4);
  for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) na[i * 4 + k] = Math.max(-127, Math.min(127, Math.round(N[i * 3 + k] * 127))); na[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, A[i])) * 255) - 128; }
  const ix = new Uint32Array(idxS.length); let prev = 0;
  for (let i = 0; i < ix.length; i++) { const d = idxS[i] - prev; ix[i] = (d << 1) ^ (d >> 31); prev = idxS[i]; }
  return { verts: nv, indices: ni, layers, bufs: [streams[0], streams[1], streams[2], na, cat(gidS, Uint8Array), cat(chS, Uint8Array), ix] };
}
const whole = section(kept.filter((p) => !p.half)), half = section(kept.filter((p) => p.half));
const payload = [];
let off = 0;
const place = (sec) => sec.bufs.map((b) => { off = (off + 3) & ~3; const o = off; payload.push([o, Buffer.from(b.buffer, b.byteOffset, b.byteLength)]); off += b.byteLength; return o; });
const head = {
  v: 1,
  credit: "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
  lo: LO.map((v) => Math.round(v * 1e5) / 1e5), size: Math.round(SIZE * 1e5) / 1e5,
  groups: GROUPS.map((g) => ({ id: g.id, key: g.key, label: g.label, layer: g.layer })),
  whole: { verts: whole.verts, indices: whole.indices, layers: whole.layers, at: place(whole) },
  half: { verts: half.verts, indices: half.indices, layers: half.layers, at: place(half) },
  axes: AXES, rings: RINGS, ref: REF, pit: Math.round(pit.y * 1e4) / 1e4,
};
// The model measured the way a photo is: its outline from the front and the side. A photo scan is compared with these.
{
  const sk = kept.find((p) => p.group === "skin").thin, lv = levelsFrom(head);
  const f = silhouette(sk, AXES, REF.height, "front"), front = measureFront(f.mask, f.lm, lv), side = measureSide(silhouette(sk, AXES, REF.height, "side").mask, sharesOf(front));
  if (!front.ok || !side.ok) throw new Error("could not measure the model's own outline: " + (front.why || side.why));
  const r5 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1e5) / 1e5]));
  head.photo = { w: r5(front.frac), d: r5(side.frac) };
  log("  outline, as shares of height: across", JSON.stringify(head.photo.w), "deep", JSON.stringify(head.photo.d));
}
const hj = Buffer.from(JSON.stringify(head), "utf8"), hpad = (4 - ((8 + hj.length) % 4)) % 4;
const body = Buffer.alloc(off);
for (const [o, b] of payload) b.copy(body, o);
const pre = Buffer.alloc(8); pre.write("SPB1", 0, "latin1"); pre.writeUInt32LE(hj.length + hpad, 4);
const raw = Buffer.concat([pre, hj, Buffer.alloc(hpad, 0x20), body]);
const gz = zlib.gzipSync(raw, { level: 9 });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, gz);
const drawn = whole.indices / 3 + (half.indices / 3) * 2;
log(`wrote ${path.relative(process.cwd(), OUT)}: ${(gz.length / 1024).toFixed(0)} KB (${(raw.length / 1024).toFixed(0)} KB unpacked) · stored ${whole.verts + half.verts} points, ${(whole.indices + half.indices) / 3} triangles · drawn ${drawn} triangles`);
