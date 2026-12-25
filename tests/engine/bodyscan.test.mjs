// Reading proportions off a photo. The "photos" here are drawings of the model itself, so the right answer is known.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { parseAtlas } from "../../src/app/body3d.js";
import { scalesFor, fit, referenceTape, RINGS } from "../../src/engine/bodyfit.mjs";
import { levelsFrom, measureFront, measureSide, sharesOf, toCm, runs, extent, LM, photoOnly, PHOTO_RINGS } from "../../src/engine/bodyscan.mjs";

const buf = zlib.gunzipSync(fs.readFileSync(new URL("../../assets/body/atlas-1.bin", import.meta.url)));
const atlas = parseAtlas(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const H = atlas.head, REF_CM = H.ref.height * 100, LV = levelsFrom(H);

import { silhouette as draw } from "../../tools/body/mesh.mjs";
const skinOf = (pos) => { const [start, count] = atlas.ranges[0]; return { pos, idx: atlas.idx.subarray(start, start + count) }; };
/** Draw the skin as a silhouette, as a camera far away would see it. view: "front" or "side". */
function silhouette(pos, view = "front", axes = H.axes) { return draw(skinOf(pos), axes, H.ref.height, view); }
// When the model is fitted its joints move with it. Run the joints through the same fit to find where they went.
function fitted(mult) {
  const t = referenceTape(H), tape = {}; for (const k of RINGS) tape[k] = t[k] * (mult[k] || 1);
  const { scales } = scalesFor(H, { heightCm: REF_CM, tape });
  const bone = H.groups.find((g) => g.key === "arm_bones").id, pts = [...H.axes.arm, ...H.axes.leg];
  const moved = fit({ head: H, pos: Float32Array.from(pts.flat()), na: new Int8Array(pts.length * 4), gid: new Uint8Array(pts.length).fill(bone), chain: Uint8Array.from(pts.map((_, i) => (i < 4 ? 1 : 2))) }, scales).pos;
  const at = (i) => [moved[i * 3], moved[i * 3 + 1], moved[i * 3 + 2]];
  return { pos: fit(atlas, scales).pos, scales, axes: { arm: [0, 1, 2, 3].map(at), leg: [4, 5, 6, 7].map(at) } };
}
const cm = (frac) => frac * REF_CM;

test("rows of a mask are read as stretches of body", () => {
  const m = { w: 20, h: 1, data: Uint8Array.from([0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]) };
  assert.deepEqual(runs(m, 0), [[1, 4], [7, 9]], "a single speck is ignored");
});
test("a drawing of the reference body measures as the reference body", () => {
  const { mask, lm } = silhouette(atlas.pos), r = measureFront(mask, lm, LV);
  assert.ok(r.ok, r.why);
  const e = extent(mask); assert.ok(Math.abs(e.height - 1000) <= 3);
  for (const k of ["shoulders", "chest", "waist", "hips", "thigh", "calf", "arm", "forearm"]) {
    const got = cm(r.frac[k]), want = H.rings[k].w * 100;
    assert.ok(Math.abs(got / want - 1) < 0.1, `${k}: read ${got.toFixed(1)} cm, the model is ${want.toFixed(1)} cm`);
    assert.ok(Math.abs(r.frac[k] / H.photo.w[k] - 1) < 0.01, `${k} matches the outline stored with the model`);
  }
  const { scales, from } = scalesFor(H, { scan: { w: r.frac } });
  for (const k of ["shoulders", "chest", "waist", "hips", "thigh", "calf", "arm", "forearm"]) { assert.ok(Math.abs(scales[k][0] - 1) < 0.01, k); assert.equal(from[k], "scan"); }
});
test("a wider waist and thicker thighs in the picture come out as wider and thicker", () => {
  const big = fitted({ waist: 1.25, hips: 1.1, thigh: 1.12, chest: 1.08, shoulders: 1.05 });
  const { mask, lm } = silhouette(big.pos, "front", big.axes), r = measureFront(mask, lm, LV);
  assert.ok(r.ok, r.why);
  const { scales } = scalesFor(H, { scan: { w: r.frac } });
  for (const [k, want] of [["waist", 1.25], ["hips", 1.1], ["thigh", 1.12], ["shoulders", 1.05], ["chest", 1.08]]) assert.ok(Math.abs(scales[k][0] - want) < 0.05, `${k}: read x${scales[k][0].toFixed(3)}, drawn x${want}`);
  for (const k of ["calf", "arm", "forearm"]) assert.ok(Math.abs(scales[k][0] - 1) < 0.05, `${k} was not changed: read x${scales[k][0].toFixed(3)}`);
});
test("a side photo gives depth at the same levels", () => {
  const front = measureFront(silhouette(atlas.pos).mask, silhouette(atlas.pos).lm, LV);
  const side = measureSide(silhouette(atlas.pos, "side").mask, sharesOf(front));
  assert.ok(side.ok, side.why);
  for (const k of ["waist", "hips"]) { const got = cm(side.frac[k]), want = H.rings[k].d * 100; assert.ok(Math.abs(got / want - 1) < 0.08, `${k} depth: read ${got.toFixed(1)}, the model is ${want.toFixed(1)}`); }
  // a deeper belly in the side picture comes out deeper, not wider
  const big = fitted({ waist: 1.2 }), f2 = measureFront(silhouette(big.pos, "front", big.axes).mask, silhouette(big.pos, "front", big.axes).lm, LV), s2 = measureSide(silhouette(big.pos, "side").mask, sharesOf(f2));
  const { scales } = scalesFor(H, { scan: { w: f2.frac, d: s2.frac } });
  assert.ok(Math.abs(scales.waist[1] - 1.2) < 0.06, `waist depth x${scales.waist[1].toFixed(3)}`);
});
test("a photo is trusted for the trunk and legs only: arms and neck are left to the tape", () => {
  const { mask, lm } = silhouette(atlas.pos), front = photoOnly(measureFront(mask, lm, LV));
  assert.deepEqual(Object.keys(front.frac).sort(), [...PHOTO_RINGS].sort());
  assert.ok(!front.lines.arm && !front.lines.forearm);
  const side = photoOnly(measureSide(silhouette(atlas.pos, "side").mask, sharesOf(front)));
  assert.ok(side.frac.thigh == null, "the hands hang in front of the thigh in a side photo");
  // with no arm in the scan, the arm follows body weight
  const { from } = scalesFor(H, { heightCm: 180, weightKg: 90, scan: { w: front.frac, d: side.frac } });
  assert.equal(from.waist, "scan"); assert.equal(from.arm, "weight"); assert.equal(from.neck, "weight");
  // and with no weight either, half of what the measured parts show
  assert.equal(scalesFor(H, { scan: { w: front.frac, d: side.frac } }).from.arm, "guess");
  assert.equal(photoOnly({ ok: false, why: "x" }).ok, false);
});
test("a picture with the body cut off is refused with a reason", () => {
  const { mask, lm } = silhouette(atlas.pos);
  mask.data.fill(0, 0, mask.w * Math.round(mask.h * 0.7));
  const r = measureFront(mask, lm, LV);
  assert.equal(r.ok, false); assert.match(r.why, /whole body/);
});
