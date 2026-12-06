// A share card: one picture of a finished workout (what you did, what you beat) to post anywhere.
// It is drawn on the phone. Nothing is uploaded; the phone's own share sheet sends it where you choose.
// Only training goes on it: no sleep, body or wearable numbers, and no private check-in.
import { S, ex, historyFor, nice, unit, fmtW } from "./store.js";
import { ACT, sheet, toast, esc, icon } from "./ui.js";
import { e1rm } from "./train.js";

const W = 1080;
// Two shapes: tall fills a phone screen (stories); post is 4:5, the tallest most feeds show uncropped.
const SHAPES = { story: { h: 1920, top: 150, bottom: 250, foot: 150 }, post: { h: 1350, top: 0, bottom: 150, foot: 70 } };
const SH = { id: null, blob: null, url: null, photo: null, note: null, t: null, shape: "story" };
const NOTE_MAX = 140;

/** The facts for the card, worked out from one finished activity. */
export function shareFacts(a) {
  const work = (a.efforts || []).filter((e) => e.kind === "work" && e.reps != null);
  const b = a.block_id ? S.blocks.find((x) => x.id === a.block_id) : null;
  const slotName = (e) => { if (!b || !e.slot_key) return null; for (const s of b.plan.sessions) { const sl = s.slots.find((x) => x.key === e.slot_key); if (sl && sl.exercise === e.exercise_id) return sl.display_name || null; } return null; };
  const by = new Map();
  for (const e of work) { if (!by.has(e.exercise_id)) by.set(e.exercise_id, { id: e.exercise_id, name: slotName(e) || ex(e.exercise_id).name, sets: [] }); by.get(e.exercise_id).sets.push(e); }
  const score = (s) => (s.weight ? e1rm(s.weight, s.reps) : s.reps);
  const lifts = [...by.values()].map((l) => {
    const top = l.sets.reduce((m, s) => (score(s) > score(m) ? s : m), l.sets[0]);
    const before = historyFor(l.id).filter((h) => h.id !== a.id && h.at < a.started_at).map((h) => h.best);
    return { name: l.name, n: l.sets.length, top, best: before.length > 0 && score(top) > Math.max(...before), beat: l.sets.some((s) => s.verdict === "beat") };
  });
  const volume = work.reduce((t, e) => t + (e.weight ? e.weight * e.reps : 0), 0);
  const e0 = (a.efforts || [])[0] || {};
  return { title: a.title || "Workout", when: nice(a.started_at), who: S.me.display_name || "", domain: a.domain, sets: work.length, lifts, volume: Math.round(volume),
    minutes: Math.round((a.duration_s || e0.duration_s || 0) / 60), beat: lifts.filter((l) => l.beat).length, bests: lifts.filter((l) => l.best).length,
    distance: e0.distance_m || null, note: a.note || "", week: b && a.week ? `Week ${a.week} of ${b.plan.weeks}` : "", plan: b ? b.title : "" };
}

const fit = (g, text, max) => { let t = String(text); if (g.measureText(t).width <= max) return t; while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1); return t.trimEnd() + "…"; };
/** Break text into at most `n` lines that fit `max` wide; the last line is cut with an ellipsis if there is more. */
function wrap(g, text, max, n) {
  const words = String(text).trim().split(/\s+/).filter(Boolean), lines = []; let cur = "";
  for (let i = 0; i < words.length; i++) {
    const tryIt = cur ? cur + " " + words[i] : words[i];
    if (g.measureText(tryIt).width <= max) { cur = tryIt; continue; }
    if (lines.length === n - 1) { cur = fit(g, cur + " " + words.slice(i).join(" "), max); i = words.length; break; }
    if (cur) lines.push(cur); cur = words[i];
  }
  if (cur) lines.push(fit(g, cur, max));
  return lines.slice(0, n);
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function trophy(g, x, y, s, color) {
  g.save(); g.translate(x, y); g.scale(s / 24, s / 24); g.strokeStyle = color; g.lineWidth = 2.2; g.lineCap = "round"; g.lineJoin = "round";
  for (const d of ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 5.5H5.2c0 2.6 1.1 4.2 3.1 4.6M16 5.5h2.8c0 2.6-1.1 4.2-3.1 4.6M12 13v4M8.5 20h7M10 17h4v3h-4z"]) g.stroke(new Path2D(d));
  g.restore();
}

/** Draw the card. Returns the canvas. */
export function drawCard(f, photo, shape = "story") {
  const SP = SHAPES[shape] || SHAPES.story, H = SP.h, T = SP.top;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), cs = getComputedStyle(document.documentElement);
  const disp = (cs.getPropertyValue("--tp-display") || "").trim() || "sans-serif", body = (cs.getPropertyValue("--tp-font") || "").trim() || "sans-serif";
  const GOLD = "#F5C451", INK = "#FFFFFF", DIM = "rgba(255,255,255,.66)", P = 72;
  // Ground: the app's deep blue with a warm corner
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#081322"); bg.addColorStop(0.55, "#0E2647"); bg.addColorStop(1, "#12305A");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.95, H * 0.9, 0, W * 0.95, H * 0.9, 760); glow.addColorStop(0, "rgba(245,196,81,.34)"); glow.addColorStop(1, "rgba(245,196,81,0)");
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  const blue = g.createRadialGradient(W * 0.1, 0, 0, W * 0.1, 0, 700); blue.addColorStop(0, "rgba(45,111,208,.5)"); blue.addColorStop(1, "rgba(45,111,208,0)");
  g.fillStyle = blue; g.fillRect(0, 0, W, H);
  if (photo) {
    // The photo fills the card; it is darkened at the top and bottom so the words stay readable.
    const k = Math.max(W / photo.width, H / photo.height), pw = photo.width * k, ph = photo.height * k;
    g.drawImage(photo, (W - pw) / 2, (H - ph) / 2, pw, ph);
    const top = g.createLinearGradient(0, 0, 0, 420 + T); top.addColorStop(0, "rgba(6,14,28,.86)"); top.addColorStop(1, "rgba(6,14,28,0)");
    g.fillStyle = top; g.fillRect(0, 0, W, 420 + T);
    const bot = g.createLinearGradient(0, H - 760, 0, H); bot.addColorStop(0, "rgba(6,14,28,0)"); bot.addColorStop(0.45, "rgba(6,14,28,.78)"); bot.addColorStop(1, "rgba(6,14,28,.94)");
    g.fillStyle = bot; g.fillRect(0, H - 760, W, 760);
  }

  g.textBaseline = "alphabetic";
  // Header
  g.fillStyle = GOLD; rr(g, P, 78 + T, 34, 8, 4); g.fill();
  g.font = `700 30px ${disp}`; g.fillStyle = GOLD; g.fillText("SPOTTER", P + 48, 92 + T);
  g.font = `500 30px ${body}`; g.fillStyle = DIM; g.textAlign = "right"; g.fillText(fit(g, [f.who, f.when].filter(Boolean).join(" · "), 560), W - P, 92 + T); g.textAlign = "left";
  // Title
  g.font = `700 92px ${disp}`; g.fillStyle = INK; g.fillText(fit(g, f.title, W - P * 2), P, 232 + T);
  g.font = `500 34px ${body}`; g.fillStyle = DIM; g.fillText(fit(g, [f.plan, f.week].filter(Boolean).join(" · ") || "Logged in Spotter", W - P * 2), P, 286 + T);

  // Stats row
  const lift = f.domain === "strength" && f.sets > 0;
  const stats = lift
    ? [[String(f.sets), "sets"], [f.volume >= 10000 ? (f.volume / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(f.volume), unit() + " lifted"], [f.minutes ? String(f.minutes) : "–", "minutes"]]
    : [[f.minutes ? String(f.minutes) : "–", "minutes"]].concat(f.distance ? [[(f.distance / (S.me.units === "kg" ? 1000 : 1609.34)).toFixed(1), S.me.units === "kg" ? "km" : "miles"]] : []);
  const winTxt = f.bests || f.beat, showN = photo ? Math.min(shape === "post" ? 2 : 5, f.lifts.length) : 0;
  g.font = `500 40px ${body}`;
  const noteLines = f.note ? wrap(g, `“${f.note}”`, W - P * 2, 3) : [], noteH = noteLines.length ? noteLines.length * 54 + 44 : 0;
  const gap = 24, bw = (W - P * 2 - gap * (stats.length - 1)) / stats.length, sy = photo ? H - SP.foot - 60 - 190 - (winTxt ? 100 : 16) - (lift ? showN * 78 : 0) : 340 + T + noteH;
  // Your note: under the title, or just above the numbers when there is a photo
  noteLines.forEach((ln, i) => { g.font = `500 40px ${body}`; g.fillStyle = INK; g.fillText(ln, P, (photo ? sy - noteH + 6 : 352 + T) + 40 + i * 54); });
  stats.forEach(([n, l], i) => {
    const x = P + i * (bw + gap);
    g.fillStyle = photo ? "rgba(8,19,34,.62)" : "rgba(255,255,255,.08)"; rr(g, x, sy, bw, 190, 32); g.fill();
    g.strokeStyle = "rgba(255,255,255,.16)"; g.lineWidth = 2; rr(g, x, sy, bw, 190, 32); g.stroke();
    g.font = `700 86px ${disp}`; g.fillStyle = INK; g.fillText(fit(g, n, bw - 48), x + 28, sy + 108);
    g.font = `500 30px ${body}`; g.fillStyle = DIM; g.fillText(l, x + 30, sy + 156);
  });

  // The win line
  let y = sy + 190 + 74;
  const win = f.bests ? `${f.bests} personal best${f.bests === 1 ? "" : "s"}` : f.beat ? `Beat last time on ${f.beat} lift${f.beat === 1 ? "" : "s"}` : "";
  if (win) {
    g.font = `700 40px ${disp}`; const tw = g.measureText(win).width;
    g.fillStyle = GOLD; rr(g, P, y - 50, tw + 112, 72, 36); g.fill();
    trophy(g, P + 24, y - 34, 40, "#3A2600"); g.fillStyle = "#2A1B00"; g.fillText(win, P + 80, y);
    y += 84;
  }

  // Lifts: every one of them. Rows tighten to fit; only a very long session ends in "+ more".
  if (lift) {
    const room = H - SP.bottom - y, n = f.lifts.length, MIN = 52;
    let show = photo ? f.lifts.slice().sort((a, b) => (b.best - a.best) || (b.beat - a.beat)).slice(0, showN) : f.lifts;
    if (!photo && n * MIN > room) show = f.lifts.slice(0, Math.max(1, Math.floor(room / MIN) - 1));
    const rowH = photo ? 78 : Math.max(MIN, Math.min(shape === "post" ? 78 : 100, Math.floor(room / (show.length + (show.length < n ? 1 : 0))))), k = rowH / 78;
    y += Math.round(Math.max(0, rowH - 78) * 0.6);
    show.forEach((l) => {
      const set = (l.top.weight ? `${fmtW(l.top.weight)} × ` : "") + l.top.reps, right = `${l.n} set${l.n === 1 ? "" : "s"} · best ${set}`;
      g.font = `500 ${Math.round(32 * Math.max(k, 0.8))}px ${body}`; g.fillStyle = l.best ? GOLD : DIM; g.textAlign = "right"; g.fillText(right, W - P, y); const rw = g.measureText(right).width; g.textAlign = "left";
      let x = P; if (l.best) { trophy(g, P, y - 34 * k, 40 * k, GOLD); x += 54 * k; }
      g.font = `600 ${Math.round(38 * Math.max(k, 0.8))}px ${body}`; g.fillStyle = INK; g.fillText(fit(g, l.name, W - P - x - rw - 30), x, y);
      g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(P, y + Math.round(24 * k), W - P * 2, 2);
      y += rowH;
    });
    if (!photo && show.length < n) { g.font = `500 30px ${body}`; g.fillStyle = DIM; g.fillText(`+ ${n - show.length} more lifts`, P, y); y += rowH; }
  }

  // Footer
  g.font = `500 28px ${body}`; g.fillStyle = "rgba(255,255,255,.5)"; g.fillText("Logged with Spotter", P, H - SP.foot);
  return c;
}

function paint() {
  const a = S.activities.find((x) => x.id === SH.id); if (!a) return null;
  const f = shareFacts(a); if (SH.note != null) f.note = SH.note.trim();
  const c = drawCard(f, SH.photo, SH.shape);
  if (SH.url) URL.revokeObjectURL(SH.url);
  SH.blob = null; SH.url = null;
  c.toBlob((b) => { SH.blob = b; if (b) SH.url = URL.createObjectURL(b); }, "image/jpeg", 0.92);
  return { f, src: c.toDataURL("image/jpeg", 0.9) };
}
function openShare(a) {
  SH.id = a.id;
  const { f, src } = paint();
  const canShare = typeof navigator.share === "function" && typeof navigator.canShare === "function";
  sheet("Share your workout", `<img id="shareimg" class="shareimg" alt="${esc(f.title)}: ${f.sets} sets${f.bests ? `, ${f.bests} personal bests` : ""}" src="${src}">
    <div class="seg" style="margin-bottom:10px"><button type="button" data-act="shareShape" data-v="story" class="${SH.shape === "story" ? "on" : ""}">Tall, fills the screen</button><button type="button" data-act="shareShape" data-v="post" class="${SH.shape === "post" ? "on" : ""}">Post, 4:5</button></div>
    <div class="flex" style="justify-content:center"><label class="tp-btn tp-ghost tp-sm">${icon("camera")} Take a photo<input type="file" id="sharecam" accept="image/*" capture="environment" hidden></label>
    <label class="tp-btn tp-ghost tp-sm">${icon("plus")} Pick a photo<input type="file" id="sharefile" accept="image/*" hidden></label>${SH.photo ? `<button type="button" class="tp-btn tp-ghost tp-sm" data-act="sharePhotoDrop">Remove photo</button>` : ""}</div>
    <label class="tp-label" for="sharenote">Note on the picture</label><textarea id="sharenote" class="tp-input" rows="2" maxlength="${NOTE_MAX}" placeholder="Say something about this workout">${esc(SH.note != null ? SH.note : f.note)}</textarea>
    <p class="small muted mt">Made on your phone, and the photo stays on it until you share. It shows this workout only: no sleep, body or wearable numbers.${canShare ? "" : " Press and hold the picture to save or copy it."}</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-act="shareSave">Save image</button>${canShare ? `<button class="tp-btn" data-act="shareSend">${icon("link")} Share</button>` : ""}</div>
    <p class="small muted">Your group already sees this workout in Friends.</p>`);
}
document.addEventListener("change", async (e) => {
  if (!e.target || (e.target.id !== "sharecam" && e.target.id !== "sharefile")) return;
  const file = (e.target.files || [])[0]; e.target.value = ""; if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    SH.photo = img; const a = S.activities.find((x) => x.id === SH.id); if (a) openShare(a);
  } catch (err) { toast("That photo could not be opened"); }
});
// Typing the note redraws the picture in place, so the keyboard stays up.
document.addEventListener("input", (e) => {
  if (!e.target || e.target.id !== "sharenote") return;
  SH.note = e.target.value.slice(0, NOTE_MAX);
  clearTimeout(SH.t); SH.t = setTimeout(() => { const r = paint(), im = document.getElementById("shareimg"); if (r && im) im.src = r.src; }, 250);
});
ACT.shareShape = (d) => { SH.shape = d.v === "post" ? "post" : "story"; const a = S.activities.find((x) => x.id === SH.id); if (a) openShare(a); };
ACT.sharePhotoDrop = () => { SH.photo = null; const a = S.activities.find((x) => x.id === SH.id); if (a) openShare(a); };
const fileName = () => { const a = S.activities.find((x) => x.id === SH.id); return `spotter-${(a?.title || "workout").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${String(a?.started_at || "").slice(0, 10)}.jpg`; };
ACT.shareOpen = (d) => { const a = S.activities.find((x) => x.id === d.id); if (a && a.ended_at) { if (SH.id !== a.id) { SH.photo = null; SH.note = null; } openShare(a); } };
ACT.shareSend = async () => {
  if (!SH.blob) return toast("One second, the picture is still being made");
  const file = new File([SH.blob], fileName(), { type: "image/jpeg" });
  try {
    if (!navigator.canShare({ files: [file] })) return toast("This phone can't share pictures from here. Use Save image.");
    await navigator.share({ files: [file] });
  } catch (e) { if (e && e.name !== "AbortError") toast("Sharing didn't open. Use Save image."); }
};
ACT.shareSave = () => {
  if (!SH.url) return toast("One second, the picture is still being made");
  const l = document.createElement("a"); l.href = SH.url; l.download = fileName(); document.body.appendChild(l); l.click(); l.remove();
  toast("Saved. On iPhone, you can also press and hold the picture.");
};
