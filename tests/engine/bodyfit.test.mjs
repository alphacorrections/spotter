// Fitting the reference body to a person's measurements.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { parseAtlas } from "../../src/app/body3d.js";
import { scalesFor, fit, isReference, referenceTape, RINGS } from "../../src/engine/bodyfit.mjs";
import { slice, ring } from "../../tools/body/mesh.mjs";

const buf = zlib.gunzipSync(fs.readFileSync(new URL("../../assets/body/atlas-1.bin", import.meta.url)));
const atlas = parseAtlas(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const H = atlas.head, REF_CM = H.ref.height * 100, REF_KG = H.ref.litres * 1.04;
const skinId = H.groups.find((g) => g.key === "skin").id;
// the skin as its own mesh, from a set of positions
function skin(pos) {
  const [start, count] = atlas.ranges[0];
  return { pos, idx: atlas.idx.subarray(start, start + count) };
}
const central = (loops) => loops.filter((l) => { const r = ring([l]); return Math.abs(r.cx) < 0.06 && r.w > 0.1; });

test("the model file opens, and every point belongs to a known group", () => {
  assert.equal(H.v, 1);
  assert.ok(atlas.verts > 50000 && atlas.idx.length / 3 > 150000);
  const ids = new Set(H.groups.map((g) => g.id));
  for (let i = 0; i < atlas.gid.length; i += 97) assert.ok(ids.has(atlas.gid[i]));
  assert.match(H.credit, /BodyParts3D/);
  for (const k of RINGS) assert.ok(H.rings[k].girth > 0.2 && H.rings[k].girth < 1.4, k);
});
test("the reference body measures like a real one", () => {
  const t = referenceTape(H);
  assert.ok(REF_CM > 165 && REF_CM < 180);
  assert.ok(t.waist > 70 && t.waist < 85, "waist " + t.waist);
  assert.ok(t.hips > 85 && t.hips < 100, "hips " + t.hips);
  assert.ok(t.thigh > 48 && t.thigh < 60, "thigh " + t.thigh);
  assert.ok(t.arm > 27 && t.arm < 36, "arm " + t.arm);
});
test("no measurements leaves the model as it is", () => {
  const { scales, from } = scalesFor(H, {});
  assert.ok(isReference(scales)); assert.equal(from.waist, "none");
  const out = fit(atlas, scales);
  let worst = 0; for (let i = 0; i < out.pos.length; i++) worst = Math.max(worst, Math.abs(out.pos[i] - atlas.pos[i]));
  assert.ok(worst < 1e-6);
});
test("the reference body's own height and weight also leave it alone", () => {
  const { scales } = scalesFor(H, { heightCm: REF_CM, weightKg: REF_KG });
  assert.ok(isReference(scales));
});
test("a tape measurement sets that ring, at equal height", () => {
  const t = referenceTape(H);
  const { scales, from } = scalesFor(H, { heightCm: REF_CM, tape: { waist: t.waist * 1.2 } });
  assert.ok(Math.abs(scales.waist[0] - 1.2) < 0.005); assert.equal(from.waist, "tape");
  // the same waist on a taller person is a slimmer waist for their height
  const tall = scalesFor(H, { heightCm: REF_CM * 1.1, tape: { waist: t.waist * 1.2 } });
  assert.ok(Math.abs(tall.scales.waist[0] - 1.2 / 1.1) < 0.005);
  // rings nobody measured move half as far
  assert.ok(scales.hips[0] > 1.05 && scales.hips[0] < 1.15); assert.equal(from.hips, "guess");
});
test("with only a weight, the waist takes more of it than the shoulders", () => {
  const { scales, from } = scalesFor(H, { heightCm: REF_CM, weightKg: REF_KG * 1.25 });
  assert.equal(from.waist, "weight");
  assert.ok(scales.waist[0] > scales.hips[0] && scales.hips[0] > scales.shoulders[0] && scales.shoulders[0] > 1);
});
test("with a photo and a tape for the same ring, the tape sets the size and the photo the shape", () => {
  const photo = { w: { waist: 0.17, hips: 0.2 }, d: { waist: 0.13, hips: 0.11 } }, ref = Object.assign({}, H, { photo: { w: { waist: 0.16, hips: 0.2 }, d: { waist: 0.12, hips: 0.11 } } });
  const g = (38 * 2.54 / 180) / (H.rings.waist.girth * 100 / (H.ref.height * 100));
  const a = scalesFor(ref, { heightCm: 180, tape: { waist: 38 * 2.54 }, scan: photo });
  assert.equal(a.from.waist, "scan");
  assert.ok(Math.abs((a.scales.waist[0] + a.scales.waist[1]) / 2 - g) < 1e-9, "the ring is as big as the tape says");
  assert.ok(Math.abs(a.scales.waist[0] / a.scales.waist[1] - (0.17 / 0.16) / (0.13 / 0.12)) < 1e-9, "and as wide for its depth as the photos show");
  // front photo only: the tape still sets the size, and the width comes from the photo
  const b = scalesFor(ref, { heightCm: 180, tape: { waist: 38 * 2.54 }, scan: { w: photo.w, d: {} } });
  assert.ok(Math.abs(b.scales.waist[0] - 0.17 / 0.16) < 1e-9 && Math.abs((b.scales.waist[0] + b.scales.waist[1]) / 2 - g) < 1e-9);
  // a photo that disagrees wildly with the tape is not believed
  const c = scalesFor(ref, { heightCm: 180, tape: { waist: 38 * 2.54 }, scan: { w: { waist: 0.3 }, d: {} } });
  assert.ok(c.scales.waist[0] / c.scales.waist[1] <= 1.28 + 1e-9 && Math.abs((c.scales.waist[0] + c.scales.waist[1]) / 2 - g) < 1e-9);
  // a ring with a photo and no tape is the photo's
  assert.ok(Math.abs(a.scales.hips[0] - 1) < 1e-9 && a.from.hips === "scan");
});
test("wild numbers are held to a sane range", () => {
  const { scales } = scalesFor(H, { heightCm: REF_CM, tape: { waist: 400, arm: 5 } });
  assert.equal(scales.waist[0], 1.5); assert.equal(scales.arm[0], 0.72);
});
test("fitting a wider waist widens the skin at the waist by that much, and leaves the head alone", () => {
  const t = referenceTape(H), { scales } = scalesFor(H, { heightCm: REF_CM, tape: { waist: t.waist * 1.2, hips: t.hips, chest: t.chest, shoulders: t.shoulders, neck: t.neck, thigh: t.thigh, calf: t.calf, arm: t.arm, forearm: t.forearm } });
  const out = fit(atlas, scales);
  const before = ring(central(slice(skin(atlas.pos), H.rings.waist.y))), after = ring(central(slice(skin(out.pos), H.rings.waist.y)));
  assert.ok(Math.abs(after.w / before.w - 1.2) < 0.02, `waist width x${(after.w / before.w).toFixed(3)}`);
  assert.ok(Math.abs(after.girth / before.girth - 1.2) < 0.02, `waist tape x${(after.girth / before.girth).toFixed(3)}`);
  const hipB = ring(central(slice(skin(atlas.pos), H.rings.hips.y))), hipA = ring(central(slice(skin(out.pos), H.rings.hips.y)));
  assert.ok(Math.abs(hipA.w / hipB.w - 1) < 0.02, "hips stay");
  for (let i = 0; i < atlas.verts; i += 13) if (atlas.gid[i] === skinId && atlas.pos[i * 3 + 1] > H.rings.neck.y + 0.09) assert.ok(Math.abs(out.pos[i * 3] - atlas.pos[i * 3]) < 1e-6);
});
test("thicker thighs and arms grow around their own bones, and both sides match", () => {
  const t = referenceTape(H), same = Object.fromEntries(RINGS.map((k) => [k, t[k]]));
  const { scales } = scalesFor(H, { heightCm: REF_CM, tape: { ...same, thigh: t.thigh * 1.15, arm: t.arm * 1.15 } });
  const out = fit(atlas, scales);
  const leg = (pos, lo, hi) => ring(slice(skin(pos), H.rings.thigh.y).filter((l) => { const r = ring([l]); return r.cx > lo && r.cx < hi; }));
  const rb = leg(atlas.pos, -0.2, -0.01), ra = leg(out.pos, -0.2, -0.01), lb = leg(atlas.pos, 0.01, 0.2), la = leg(out.pos, 0.01, 0.2);
  assert.ok(Math.abs(ra.girth / rb.girth - 1.15) < 0.03, `right thigh x${(ra.girth / rb.girth).toFixed(3)}`);
  assert.ok(Math.abs(la.girth / lb.girth - 1.15) < 0.03, `left thigh x${(la.girth / lb.girth).toFixed(3)}`);
  assert.ok(Math.abs(ra.cx - rb.cx) < 0.006, "the thigh thickens in place");
});
