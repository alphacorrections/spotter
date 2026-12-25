// Photo scan: reads your proportions off a front photo (and a side photo, if you add one) so the model can
// be reshaped to you. The photo is read on this phone by a pose model that ships with the app (assets/scan,
// MediaPipe Pose). It is never saved and never sent anywhere; only the widths it produced are kept.
import { S, touchMe, ymd, isKg } from "./store.js";
import { ACT, sheet, closeSheet, toast, esc, icon, field, numVal } from "./ui.js";
import { levelsFrom, measureFront, measureSide, sharesOf, fractions, refineMask, photoOnly } from "../engine/bodyscan.mjs";

const DIR = "assets/scan/";
const SC = { host: null, front: null, side: null, step: "intro", busy: false, err: "" };
const NAMES = { shoulders: "Shoulders", chest: "Chest", waist: "Waist", hips: "Hips", thigh: "Thigh", calf: "Calf" };
const COLORS = { shoulders: "#5aa9ff", chest: "#36d399", waist: "#ffb648", hips: "#ff8a4c", thigh: "#b592ff", calf: "#7cc0ff" };

// ---------------------------------------------------------------- the pose model, loaded the first time it is needed
let posing = null;
function loadPose() {
  if (posing) return posing;
  posing = new Promise((ok, bad) => {
    const start = () => {
      try {
        const pose = new window.Pose({ locateFile: (f) => DIR + f });
        pose.setOptions({ modelComplexity: 1, smoothLandmarks: false, enableSegmentation: true, smoothSegmentation: false, selfieMode: false, minDetectionConfidence: 0.4, minTrackingConfidence: 0.4 });
        pose.initialize().then(() => ok(pose), bad);
      } catch (e) { bad(e); }
    };
    if (window.Pose) return start();
    const s = document.createElement("script");
    s.src = DIR + "pose.js"; s.onload = start; s.onerror = () => bad(new Error("offline"));
    document.head.appendChild(s);
  });
  posing.catch(() => { posing = null; });
  return posing;
}
/** Run the model on a canvas. Returns { lm: [{x, y}] in canvas pixels, mask: { w, h, data } } or null when nobody is found. */
async function analyse(canvas) {
  const pose = await loadPose();
  const once = () => new Promise((ok, bad) => { let got = null; pose.onResults((r) => { got = r; }); pose.send({ image: canvas }).then(() => ok(got), bad); });
  await once();                      // the first pass finds the person, the second refines it
  const r = await once();
  if (!r || !r.poseLandmarks || !r.segmentationMask) return null;
  const w = canvas.width, h = canvas.height, c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(r.segmentationMask, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4] > 127 && px[i * 4 + 3] > 127 ? 1 : 0;   // the mask is drawn in red where the person is
  const lm = r.poseLandmarks.map((p) => ({ x: p.x * w, y: p.y * h, v: p.visibility == null ? 1 : p.visibility }));
  // sharpen the model's rough outline with the photo's own colours (opens the gap between arm and body)
  const rgba = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  return { lm, mask: refineMask(rgba, { w, h, data }, lm) };
}
/** A photo file as a canvas no taller than 960 px, turned the right way up. */
async function toCanvas(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) { src = await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error("That file could not be opened as a photo.")); im.src = URL.createObjectURL(file); }); }
  const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight, k = Math.min(1, 960 / Math.max(sw, sh));
  const c = document.createElement("canvas"); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close(); else if (src.src) URL.revokeObjectURL(src.src);
  return c;
}

// ---------------------------------------------------------------- the sheet
const heightCm = () => S.me.height_cm || null;
const show = (frac) => { const cm = frac * heightCm(); return isKg() ? `${Math.round(cm * 10) / 10} cm` : `${Math.round((cm / 2.54) * 10) / 10} in`; };
export function openScan(host) { SC.host = host; SC.front = null; SC.side = null; SC.step = "intro"; SC.err = ""; draw(); }

function draw() {
  const lock = `<p class="small muted scanlock">${icon("check")} Read on this phone. The photo is not saved and not sent anywhere.</p>`;
  if (SC.busy) return sheet("Photo scan", `<div class="scanbusy"><span class="bspin"></span><b>Reading the photo</b><span class="small muted">The first time takes a little longer: the scanner (about 16 MB) is being fetched.</span></div>${lock}`);
  if (SC.step === "intro") {
    const needH = !heightCm();
    return sheet("Photo scan", `<p class="bwhy">One photo from the front sets how wide your shoulders, chest, waist, hips and legs are for your height. A second from the side adds depth. The model is then reshaped to match.</p>
      <div class="deep scantips"><b>For a good read</b><ul><li>Whole body in the frame, head to feet, phone upright at about chest height.</li><li>Stand tall, feet a little apart, arms held slightly away from your sides.</li><li>Fitted clothes, or none above the waist. Loose clothes read as width.</li><li>A plain wall behind you helps.</li></ul></div>
      <p class="small muted">A photo shows your outline. It cannot see muscle, fat or anything inside you, and it is no substitute for a tape measure, let alone a DEXA scan. You can drag every line before you save. Arms and neck follow your weight, or a tape measure if you add one: a photo cannot size them reliably.</p>
      ${needH ? (isKg() ? field("scanh", "Your height (cm)", "", "175", "text", "decimal") : `<div class="fgrid">${field("scanft", "Your height (ft)", "", "5", "text", "numeric")}${field("scanin", "and inches", "", "10", "text", "decimal")}</div>`) : ""}
      ${SC.err ? `<p class="scanerr">${esc(SC.err)}</p>` : ""}
      <input type="file" accept="image/*" id="scanfile" class="scanfile" data-view="front">
      <div class="acts"><button class="tp-btn tp-ghost" data-close>Not now</button><button class="tp-btn" data-act="scanPick" data-view="front">${icon("body")} Choose the front photo</button></div>${lock}`);
  }
  const view = SC.step, R = SC[view], lines = flat(R.lines);
  const rowsHtml = Object.keys(NAMES).filter((k) => R.frac[k] != null).map((k) => `<div class="kv"><span><i class="bdot" style="background:${COLORS[k]}"></i> ${NAMES[k]}</span><b>${show(R.frac[k])} ${view === "front" ? "across" : "deep"}</b></div>`).join("");
  sheet(view === "front" ? "Check the lines" : "Check the side", `<p class="small muted">Each line should end on the edge of your body. Drag any end that is off. The dashed lines mark the top of your head and the floor.</p>
    <div class="scanbox" id="scanbox" style="aspect-ratio:${R.img.width}/${R.img.height}"><img src="${R.url}" alt="Your photo with measuring lines" draggable="false">
      <svg viewBox="0 0 ${R.img.width} ${R.img.height}" preserveAspectRatio="none" id="scansvg">${overlay(R, lines)}</svg></div>
    ${(R.notes || []).includes("arms") ? `<p class="scanerr">Your arms look close to your body here, so the chest and waist lines may include them. Drag the ends in to your torso, or retake with your arms a little further out.</p>` : ""}
    <div class="deep" id="scanrows">${rowsHtml}</div>
    <input type="file" accept="image/*" id="scanfile" class="scanfile">
    <div class="acts"><button class="tp-btn tp-ghost" data-act="scanPick" data-view="${view}">Different photo</button>${view === "front" ? `<button class="tp-btn tp-ghost" data-act="scanPick" data-view="side">Add a side photo</button>` : ""}<button class="tp-btn" data-act="scanSave">Use this</button></div>
    <p class="small muted scanlock">${icon("check")} Read on this phone. The photo is not saved and not sent anywhere.</p>`);
  bindDrag();
}
const flat = (lines) => Object.entries(lines).flatMap(([k, v]) => (Array.isArray(v) ? v.map((l, i) => ({ k, i, l })) : v ? [{ k, i: -1, l: v }] : []));
function overlay(R, lines) {
  const w = R.img.width, u = Math.max(2, w / 180);
  let h = `<line class="ext" x1="0" x2="${w}" y1="${R.top}" y2="${R.top}" data-ext="top"/><line class="ext" x1="0" x2="${w}" y1="${R.bottom}" y2="${R.bottom}" data-ext="bottom"/>
    <rect class="grab" x="0" y="${R.top - u * 6}" width="${w}" height="${u * 12}" data-ext="top"/><rect class="grab" x="0" y="${R.bottom - u * 6}" width="${w}" height="${u * 12}" data-ext="bottom"/>`;
  lines.forEach(({ k, l }, n) => {
    h += `<line x1="${l.x0}" y1="${l.y0}" x2="${l.x1}" y2="${l.y1}" stroke="${COLORS[k]}" stroke-width="${u}" stroke-linecap="round"/>`;
    for (const e of [0, 1]) h += `<circle cx="${e ? l.x1 : l.x0}" cy="${e ? l.y1 : l.y0}" r="${u * 2.2}" fill="#fff" stroke="${COLORS[k]}" stroke-width="${u * 0.8}"/><circle class="grab" cx="${e ? l.x1 : l.x0}" cy="${e ? l.y1 : l.y0}" r="${u * 8}" data-n="${n}" data-e="${e}"/>`;
  });
  return h;
}
function refresh() {
  const R = SC[SC.step], svg = document.getElementById("scansvg"), rows = document.getElementById("scanrows");
  R.frac = fractions(R.lines, R.bottom - R.top + 1);
  if (svg) svg.innerHTML = overlay(R, flat(R.lines));
  if (rows) rows.innerHTML = Object.keys(NAMES).filter((k) => R.frac[k] != null).map((k) => `<div class="kv"><span><i class="bdot" style="background:${COLORS[k]}"></i> ${NAMES[k]}</span><b>${show(R.frac[k])} ${SC.step === "front" ? "across" : "deep"}</b></div>`).join("");
}
function bindDrag() {
  const svg = document.getElementById("scansvg"); if (!svg) return;
  let hold = null;
  const pt = (e) => { const r = svg.getBoundingClientRect(), R = SC[SC.step]; return { x: ((e.clientX - r.left) / r.width) * R.img.width, y: ((e.clientY - r.top) / r.height) * R.img.height }; };
  svg.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".grab"); if (!t) return;
    hold = t.dataset.ext ? { ext: t.dataset.ext } : { n: +t.dataset.n, e: +t.dataset.e };
    try { svg.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
    e.preventDefault();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!hold) return;
    const R = SC[SC.step], p = pt(e);
    if (hold.ext) { if (hold.ext === "top") R.top = Math.max(0, Math.min(R.bottom - 50, p.y)); else R.bottom = Math.min(R.img.height - 1, Math.max(R.top + 50, p.y)); }
    else {
      const item = flat(R.lines)[hold.n]; if (!item) return;
      const l = item.l, level = l.y0 === l.y1;
      const x = Math.max(0, Math.min(R.img.width - 1, p.x)), y = Math.max(0, Math.min(R.img.height - 1, p.y));
      if (hold.e) { l.x1 = x; if (!level) l.y1 = y; } else { l.x0 = x; if (!level) l.y0 = y; }
      if (level && l.x0 > l.x1) { const t = l.x0; l.x0 = l.x1; l.x1 = t; hold.e = 1 - hold.e; }
    }
    refresh();
  });
  const end = () => { hold = null; };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
}

ACT.scanPick = (d) => {
  if (!heightCm()) {
    let cm = null;
    if (isKg()) cm = numVal("scanh"); else { const ft = numVal("scanft"), inch = numVal("scanin"); if (ft != null || inch != null) cm = ((ft || 0) * 12 + (inch || 0)) * 2.54; }
    if (cm == null || cm < 90 || cm > 250) return toast("Enter your height first");
    S.me.height_cm = Math.round(cm * 10) / 10; touchMe();
  }
  const input = document.getElementById("scanfile"); if (!input) return;
  input.dataset.view = d.view;
  input.onchange = () => { const f = input.files && input.files[0]; if (f) read(f, d.view); };
  input.click();
};
async function read(file, view) {
  SC.busy = true; SC.err = ""; draw();
  let fail = "";
  try {
    const img = await toCanvas(file), found = await analyse(img);
    if (!found) fail = "No one was found in that photo. Try one with your whole body in the frame.";
    else {
      const head = SC.host.head();
      const res = photoOnly(view === "front" ? measureFront(found.mask, found.lm, levelsFrom(head)) : measureSide(found.mask, sharesOf(SC.front)));
      if (!res.ok) fail = res.why || "That photo could not be read.";
      else { SC[view] = Object.assign(res, { img, url: img.toDataURL("image/jpeg", 0.82) }); SC.step = view; }
    }
  } catch (e) {
    fail = e && e.message === "offline" ? "The scanner could not be fetched. Check your connection and try again." : "The scanner did not run on this phone. Enter tape measurements instead.";
  }
  SC.busy = false;
  if (fail) { SC.err = fail; if (!SC[SC.step]) SC.step = "intro"; if (SC.step !== "intro") toast(fail); }
  draw();
}
// For the calibration script and the tests: read one picture without the sheet.
if (typeof window !== "undefined") window.__scanRead = async (file, view, head, front) => {
  const img = await toCanvas(file), found = await analyse(img);
  if (!found) return { ok: false, why: "nobody found" };
  return photoOnly(view === "front" ? measureFront(found.mask, found.lm, levelsFrom(head)) : measureSide(found.mask, sharesOf(front)));
};
ACT.scanSave = () => {
  if (!SC.front) return;
  const r5 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]));
  S.me.settings.bodyscan = { on: ymd(), w: r5(SC.front.frac), d: SC.side ? r5(SC.side.frac) : {} };
  S.me.settings.body_fit = true;
  touchMe();
  SC.front = null; SC.side = null;   // let go of the pictures
  closeSheet();
  if (SC.host) SC.host.done();
  toast("Model fitted to your photo");
};
