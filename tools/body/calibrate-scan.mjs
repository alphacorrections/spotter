// Measures the reference body with the app's own photo scanner, and saves what it reads to src/data/scan-ref.json.
// A person's scan is compared with these numbers, so whatever the scanner does consistently (where it puts a hip,
// how it rounds an edge) cancels out. Run again if the model file or the scanner files change:
//   node tools/body/calibrate-scan.mjs            (needs the test set-up: tests/e2e)
// Pass --check to print how well it then reads bodies of known shape, without saving.
// Pass --fixtures <dir> to save a front and a side picture of the "bigger" body, for the browser tests.
import fs from "node:fs";
import path from "node:path";
import { chromium, serveApp, onboard, ROOT } from "../../tests/e2e/lib.mjs";

const check = process.argv.includes("--check"), fx = process.argv.indexOf("--fixtures"), fixtures = fx > 0 ? process.argv[fx + 1] : null;
const BIGGER = { waist: 1.25, hips: 1.12, chest: 1.08, shoulders: 1.04, thigh: 1.12, calf: 1.05, arm: 1.1, forearm: 1.04 };
const SLIMMER = { waist: 0.9, hips: 0.94, chest: 0.95, shoulders: 0.97, thigh: 0.9, calf: 0.95, arm: 0.9, forearm: 0.95 };
const app = await serveApp(), browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 720, height: 1280 }, deviceScaleFactor: 1, serviceWorkers: "block", reducedMotion: "reduce" })).newPage();
  page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
  await page.goto("http://127.0.0.1:4173/");
  await onboard(page, "Calibrate");
  await page.evaluate(() => { location.hash = "#body"; });
  await page.waitForFunction(() => window.__body && window.__body.view, null, { timeout: 30000 });
  await page.locator('[data-act="bodyBig"]').click();
  await page.waitForTimeout(500);
  // Draw the model as a photo: plain wall, skin tone, no floor ring, seen square-on. `mult` reshapes it first.
  const read = (mult, pictures) => page.evaluate(async ([mult, pictures]) => {
    const B = window.__body, v = B.view, head = B.atlas.head, { scalesFor, fit, referenceTape } = window.__bodyFit;
    const t = referenceTape(head), tape = {}; for (const k of Object.keys(t)) tape[k] = t[k] * ((mult && mult[k]) || 1);
    const o = fit(B.atlas, scalesFor(head, { heightCm: head.ref.height * 100, tape }).scales); v.setShape(o.pos, o.na);
    v.pad = { top: 0, bottom: 0 }; v.look = { bgA: [0.86, 0.84, 0.8], bgB: [0.74, 0.72, 0.69], skin: [0.8, 0.62, 0.5], floor: false };
    v.layers({ muscle: false, bone: false, organ: false, skin: "solid" }); v.select(null); v.pulse(false);
    const face = (yaw) => { Object.assign(v.cam, v.home, { yaw, pitch: 0 }); v._spin = null; v.resize(); v.draw(); };
    if (pictures) { face(0); const f = v.canvas.toDataURL("image/jpeg", 0.9); face(Math.PI / 2); return { front: f, side: v.canvas.toDataURL("image/jpeg", 0.9) }; }
    const shot = async (yaw) => { face(yaw); const url = v.canvas.toDataURL("image/png"); return new File([await (await fetch(url)).blob()], "p.png", { type: "image/png" }); };
    const front = await window.__scanRead(await shot(0), "front", head);
    if (!front.ok) return { err: front.why };
    const side = await window.__scanRead(await shot(Math.PI / 2), "side", head, front);
    return { w: front.frac, d: side.ok ? side.frac : {} };
  }, [mult, pictures]);
  if (fixtures) {
    const pic = await read(BIGGER, true);
    fs.mkdirSync(fixtures, { recursive: true });
    for (const k of ["front", "side"]) fs.writeFileSync(path.join(fixtures, `body-${k}.jpg`), Buffer.from(pic[k].split(",")[1], "base64"));
    console.log("saved", path.join(fixtures, "body-front.jpg"), "and body-side.jpg");
  }
  const ref = await read(null);
  if (ref.err) throw new Error("could not read the reference body: " + ref.err);
  const r5 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1e5) / 1e5]));
  const out = { w: r5(ref.w), d: r5(ref.d) };
  console.log("reference, as shares of height:", JSON.stringify(out));
  if (!check && !fixtures) { fs.writeFileSync(path.join(ROOT, "src/data/scan-ref.json"), JSON.stringify(out) + "\n"); console.log("saved src/data/scan-ref.json"); }
  else if (check) {
    for (const [name, mult] of [["bigger", BIGGER], ["slimmer", SLIMMER]]) {
      const got = await read(mult);
      console.log(name + ":", Object.keys(out.w).map((k) => `${k} drawn x${mult[k]} read x${(got.w[k] / out.w[k]).toFixed(3)}`).join(" · "));
      console.log("  depth:", Object.keys(out.d).map((k) => `${k} drawn x${mult[k]} read x${(got.d[k] / out.d[k]).toFixed(3)}`).join(" · "));
    }
  }
} finally { await browser.close(); app.close(); }
