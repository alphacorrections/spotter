// Import a routine: a photo, screenshot, PDF, text file or pasted text of what someone already does.
// Coach reads it into plain data (days, lifts, sets, reps). The app matches each lift to its library,
// shows the whole plan, and builds it only when they tap Start or Save. Unmatched lifts become their own lifts.
import { S, touch, save, uid, ex, ymd, allExercises, gear, unit , finished, nice } from "./store.js";
import { ACT, render, go, sheet, closeSheet, toast, esc, icon, field, val, pill } from "./ui.js";
import { CLOUD } from "./cloud.js";
import { startBlock, isNoGo } from "./train.js";

const IMP = { files: [], text: "", busy: false, r: null };
const MAX_IMG = 4, MAX_PDF = 5e6, MAX_TEXT = 20000;
const W = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], WN = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
// Training days spread across the week when the routine doesn't say which days.
const SPREAD = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

// ---------------------------------------------------------------- reading files
const b64 = (dataUrl) => String(dataUrl).split(",")[1] || "";
const asDataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
const asText = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result || "")); r.onerror = no; r.readAsText(blob); });
/** Photos are shrunk to 1600px on the long side: plenty to read handwriting, small enough to send fast. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return { type: "image", media: "image/jpeg", data: b64(c.toDataURL("image/jpeg", 0.82)), name: file.name || "Photo", thumb: c.toDataURL("image/jpeg", 0.5) };
  } finally { URL.revokeObjectURL(url); }
}
async function addFiles(list) {
  for (const f of list) {
    const t = (f.type || "").toLowerCase(), n = (f.name || "").toLowerCase();
    try {
      if (t.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|gif)$/.test(n)) {
        if (IMP.files.filter((x) => x.type === "image").length >= MAX_IMG) { toast(`Up to ${MAX_IMG} photos`); continue; }
        IMP.files.push(await shrink(f));
      } else if (t === "application/pdf" || n.endsWith(".pdf")) {
        if (f.size > MAX_PDF) { toast("That PDF is too big. Try a screenshot of the pages instead."); continue; }
        if (IMP.files.some((x) => x.type === "pdf")) { toast("One PDF at a time"); continue; }
        IMP.files.push({ type: "pdf", media: "application/pdf", data: b64(await asDataUrl(f)), name: f.name || "PDF" });
      } else if (t.startsWith("text/") || /\.(txt|csv|md|tsv)$/.test(n)) {
        IMP.text = (IMP.text ? IMP.text + "\n\n" : "") + (await asText(f)).slice(0, MAX_TEXT);
      } else toast(`${f.name || "That file"} can't be read. Use a photo, screenshot, PDF or text.`);
    } catch (e) { toast(`${f.name || "That file"} could not be opened`); }
  }
  draw();
}
document.addEventListener("change", (e) => {
  if (e.target && (e.target.id === "impcam" || e.target.id === "impfile")) { addFiles([...(e.target.files || [])]); e.target.value = ""; }
});
document.addEventListener("input", (e) => { if (e.target && e.target.id === "imptext") IMP.text = e.target.value; });

// ---------------------------------------------------------------- the sheets
function fileList() {
  if (!IMP.files.length) return "";
  return `<div class="impfiles">` + IMP.files.map((f, i) => `<div class="impfile">${f.thumb ? `<img src="${f.thumb}" alt="">` : `<span class="tp-tile">${icon("list")}</span>`}<span class="grow">${esc(f.name)}</span><button type="button" class="tp-btn tp-ghost tp-sm" data-act="impDrop" data-i="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></div>`).join("") + `</div>`;
}
function draw() {
  const el = document.getElementById("impfiles"); if (el) el.innerHTML = fileList();
  const t = document.getElementById("imptext"); if (t && t.value !== IMP.text) t.value = IMP.text;
}
ACT.importAsk = () => {
  if (!CLOUD.ready() || !CLOUD.on()) return toast("Sign in first. Coach reads your routine on the server.");
  IMP.busy = false; IMP.r = null;
  sheet("Import your routine", `<p class="small muted">Take a photo of your routine, upload a screenshot, PDF or text file, or paste it. Coach reads it and builds it as a plan. You see it all before anything is saved.</p>
    <div class="flex mt"><label class="tp-btn tp-sm">${icon("camera")} Take a photo<input type="file" id="impcam" accept="image/*" capture="environment" hidden></label>
    <label class="tp-btn tp-ghost tp-sm">${icon("plus")} Upload files<input type="file" id="impfile" accept="image/*,application/pdf,.pdf,text/plain,.txt,.csv,.md" multiple hidden></label></div>
    <div id="impfiles">${fileList()}</div>
    <label class="tp-label" for="imptext">Or paste it</label><textarea id="imptext" class="tp-input" rows="5" placeholder="Push: bench 4x6-8, incline DB 3x10…">${esc(IMP.text)}</textarea>
    <p class="small muted">Uses one of your Coach questions for today. Your photos go to Claude to be read and are not kept.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="impRead" id="impgo">Read it</button></div>`);
};
ACT.impDrop = (d) => { IMP.files.splice(+d.i, 1); draw(); };

function library() {
  const lib = {};
  for (const e of allExercises()) { if (e.domain !== "strength") continue; (lib[(e.muscles || [])[0] || "other"] ||= []).push(e.id); }
  return lib;
}
ACT.impRead = async () => {
  if (IMP.busy) return;
  const text = (document.getElementById("imptext")?.value ?? IMP.text).trim();
  if (!IMP.files.length && !text) return toast("Add a photo, a file, or paste your routine");
  IMP.busy = true;
  const btn = document.getElementById("impgo"); if (btn) { btn.disabled = true; btn.textContent = "Reading… up to a minute"; }
  try {
    const j = await CLOUD.api("POST", "/functions/v1/coach", { action: "import", day: ymd(), files: IMP.files.map(({ type, media, data }) => ({ type, media, data })), text, library: library() });
    if (!j || !j.ok) { toast((j && j.error) || "Coach could not read that. Try again."); return; }
    IMP.r = clean(j.routine); IMP.from = "import"; preview();
  } catch (e) { toast("Could not reach Coach. Check your connection."); }
  finally { IMP.busy = false; const b2 = document.getElementById("impgo"); if (b2) { b2.disabled = false; b2.textContent = "Read it"; } }
};

// ---------------------------------------------------------------- turning Coach's reading into a plan
const int = (v, lo, hi, d) => { if (v == null || v === "") return d; const n = Math.round(+v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, n) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, n);
/** Trust nothing from the server's reply: clamp every number, check every id against the library. */
export function clean(r) {
  const known = new Set(allExercises().map((e) => e.id)), days = [];
  for (const d of (Array.isArray(r && r.days) ? r.days : []).slice(0, 7)) {
    const lifts = [];
    for (const x of (Array.isArray(d && d.exercises) ? d.exercises : []).slice(0, 14)) {
      const name = str(x && x.name, 60); if (!name && !(x && known.has(x.exercise))) continue;
      const lo = int(x.reps && x.reps[0], 1, 300, 8), hi = int(x.reps && x.reps[1], lo, 300, Math.max(lo, 12));
      lifts.push({ name: name || ex(x.exercise).name, exercise: known.has(x.exercise) ? x.exercise : null, sets: int(x.sets, 1, 10, 3), reps: [lo, hi],
        seconds: !!x.seconds, bodyweight: !!x.bodyweight, region: ["upper", "lower", "core"].includes(x.region) ? x.region : "upper",
        superset: /^[A-Z]$/.test(String(x.superset || "")) ? x.superset : null, note: str(x.note, 120) || null });
    }
    if (lifts.length) days.push({ title: str(d.title, 40) || `Day ${days.length + 1}`, weekday: W.includes(d.weekday) ? d.weekday : null, lifts });
  }
  return { title: str(r && r.title, 50) || "My routine", focus: ["hypertrophy", "strength", "maintain", "general"].includes(r && r.focus) ? r.focus : (S.me.settings.focus || "hypertrophy"),
    weeks: int(r && r.weeks, 4, 16, 8), days, notes: str(r && r.notes, 300) };
}
/** Which weekday each day lands on: the routine's own days if it names them all, otherwise spread out. */
function weekdays(days) {
  const named = days.map((d) => d.weekday);
  if (named.every(Boolean) && new Set(named).size === named.length) return named.map((w) => W.indexOf(w));
  return SPREAD[days.length];
}
const BW_IDS = (id) => id && ex(id).load_type === "bodyweight";
/** The plan, as a template the app can start. Lifts Coach couldn't match are made as the person's own lifts. */
export function buildTemplate(r, title, create) {
  const at = weekdays(r.days), rot = W.map((w) => ({ rest: true, suggest: ["walking", "mobility"], suggested_weekday: w })), equip = new Set(), sessions = [];
  r.days.forEach((d, i) => {
    const key = `day_${i + 1}`, letters = {};
    d.lifts.forEach((x) => { if (x.superset) letters[x.superset] = (letters[x.superset] || 0) + 1; });
    const slots = d.lifts.map((x, j) => {
      let id = x.exercise;
      if (!id) {
        const same = S.exercises.find((e) => e.name.toLowerCase() === x.name.toLowerCase());
        id = same ? same.id : create ? makeLift(x) : "new:" + j;
      }
      const e = ex(id), bw = x.bodyweight || BW_IDS(id), lower = (e.region || x.region) === "lower";
      if (e.equipment && !["none", "other"].includes(e.equipment)) equip.add(e.equipment);
      const s = { key: `${key}.l${j + 1}`, role: j < 2 && !x.seconds ? "primary" : "accessory", exercise: id, sets: x.sets, reps: { base: x.reps } };
      if (x.exercise && x.name && x.name.toLowerCase() !== e.name.toLowerCase()) s.display_name = x.name;
      if (x.seconds) s.measure = "seconds";
      if (bw) s.load = "bodyweight"; else s.increment = lower && ["barbell", "machine", "cable"].includes(e.equipment) ? 10 : 5;
      if (x.superset && letters[x.superset] > 1) s.superset = x.superset;
      if (x.note) s.note = x.note;
      if (e.muscles && e.muscles[0]) s.swap_tags = [e.muscles[0]];
      return s;
    });
    sessions.push({ key, title: d.title, subtitle: `${d.lifts.length} lifts, from your routine`, slots });
    rot[at[i]] = { session: key, suggested_weekday: W[at[i]] };
  });
  return {
    schema_version: 1, slug: "my-" + uid().slice(0, 8), title: str(title, 50) || r.title, summary: "Your own routine, imported.", author: S.me.display_name || "Me",
    focus: r.focus, level: "intermediate", weeks: r.weeks, days_per_week: r.days.length, units: unit(), equipment: [...equip],
    phases: [{ key: "base", name: "Your routine", weeks: [1, r.weeks], note: "Add reps until you reach the top of each range, then add weight." }],
    rotation: rot,
    progression: { type: "double_progression", increment: { upper: 5, lower: 10, core: 10 }, overshoot: { reps_over: 4, increments: 2 } },
    roles: { primary: { sets: 3, rest_s: 150, effort: { rir: [1, 2], last_set: "as_others", text: "Stop 1 to 2 reps short of failure" } },
             accessory: { sets: 3, rest_s: 75, effort: { rir: [0, 1], last_set: "as_others", text: "Stop 1 to 2 reps short of failure" } } },
    sessions,
  };
}
function makeLift(x) {
  const e = touch({ id: "u_" + uid().replace(/-/g, "").slice(0, 16), name: x.name, domain: "strength", equipment: "other", primary_muscles: [], muscles: [], secondary: [],
    region: x.region, load_type: x.bodyweight ? "bodyweight" : "external", measure: x.seconds ? "seconds" : "reps" });
  S.exercises.push(e);
  return e.id;
}

// ---- A plan from workouts you've already logged: each one you pick becomes a day.
const LOGS = { on: new Set() };
const logged = () => finished("strength").filter((a) => (a.efforts || []).some((e) => e.kind === "work" && e.reps != null)).slice(-20).reverse();
/** One logged workout as a plan day: the lifts in the order done, sets as done, reps as a range around what was done. */
export function dayFromActivity(a) {
  const by = new Map();
  for (const e of (a.efforts || []).filter((x) => x.kind === "work" && x.reps != null)) { if (!by.has(e.exercise_id)) by.set(e.exercise_id, []); by.get(e.exercise_id).push(e); }
  const lifts = [...by.entries()].map(([id, es]) => {
    const x = ex(id), reps = es.map((e) => Math.round(e.reps)), lo = Math.max(1, Math.min(...reps)), hi = Math.max(...reps), secs = x.measure === "seconds";
    return { name: x.name, exercise: id, sets: Math.min(8, es.length), reps: [lo, hi - lo >= 2 ? hi : lo + (secs ? 15 : lo >= 12 ? 3 : 2)], seconds: secs,
      bodyweight: x.load_type === "bodyweight" || es.every((e) => !e.weight), region: x.region || "upper", superset: null, note: null };
  });
  // Off-plan workouts are all called "Workout", so name the day for what it trained.
  const low = lifts.filter((l) => l.region === "lower").length / (lifts.length || 1), kind = low > 0.6 ? "Lower" : low < 0.25 ? "Upper" : "Full body";
  return { title: a.title && !/^workout$/i.test(a.title) ? a.title : `${kind}, ${new Date(a.started_at).toLocaleDateString("en-US", { weekday: "long" })}`, weekday: W[(new Date(a.started_at).getDay() + 6) % 7], lifts };
}
function logsBody() {
  const list = logged();
  return list.map((a) => { const d = dayFromActivity(a), on = LOGS.on.has(a.id);
    return `<button type="button" class="tp-row logpick${on ? " on" : ""}" data-act="fromLogsPick" data-id="${a.id}" aria-pressed="${on}"><span class="tp-tile">${icon(on ? "check" : "dumbbell")}</span><span class="tp-t"><b>${esc(a.title || "Workout")}</b><span>${esc(nice(a.started_at))} · ${d.lifts.length} lift${d.lifts.length === 1 ? "" : "s"}${a.block_id ? "" : " · off plan"}</span></span></button>`; }).join("");
}
ACT.fromLogsAsk = () => {
  const list = logged();
  if (!list.length) return sheet("Build a plan from your workouts", `<p class="muted">Nothing logged yet. Log your next few workouts with the + button, "A workout, off plan", picking lifts as you go. Then come back here and turn them into your plan.</p><div class="acts"><button class="tp-btn" data-close>OK</button></div>`);
  // Start with the off-plan workouts from the last two weeks, one per title (the newest).
  LOGS.on = new Set(); const seen = new Set(), cut = new Date(Date.now() - 14 * 864e5).toISOString();
  for (const a of list) { const t = /^workout$/i.test(a.title || "") ? a.id : a.title; if (a.block_id || a.started_at < cut || seen.has(t) || LOGS.on.size >= 7) continue; seen.add(t); LOGS.on.add(a.id); }
  sheet("Build a plan from your workouts", `<p class="small muted">Pick the workouts that make up your week. Each one becomes a day, with the lifts, sets and reps you did. You see the plan before anything is saved.</p>
    <div class="glass" id="logsbody">${logsBody()}</div>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="fromLogsDo">Build it</button></div>`);
};
ACT.fromLogsPick = (d) => { if (LOGS.on.has(d.id)) LOGS.on.delete(d.id); else if (LOGS.on.size >= 7) return toast("Seven days at most"); else LOGS.on.add(d.id); document.getElementById("logsbody").innerHTML = logsBody(); };
ACT.fromLogsDo = () => {
  const picks = logged().filter((a) => LOGS.on.has(a.id)).reverse();
  if (!picks.length) return toast("Pick at least one workout");
  const days = picks.map(dayFromActivity), used = new Set();
  // Two workouts on the same weekday can't both keep it; let the plan spread the days instead.
  if (days.some((d) => used.has(d.weekday) || !used.add(d.weekday))) days.forEach((d) => { d.weekday = null; });
  IMP.r = { title: "My plan", focus: S.me.settings.focus || "hypertrophy", weeks: 8, days, notes: "" }; IMP.from = "logs";
  preview();
};
function preview() {
  const r = IMP.r;
  if (!r.days.length) return sheet("Nothing to build", `<p class="muted">No lifts were found in that. Try a clearer photo, or paste it as text.</p><div class="acts"><button class="tp-btn" data-act="importAsk">Try again</button></div>`);
  const at = weekdays(r.days), news = r.days.reduce((n, d) => n + d.lifts.filter((x) => !x.exercise).length, 0);
  const avoid = r.days.flatMap((d) => d.lifts.filter((x) => x.exercise && isNoGo(x.exercise)).map((x) => x.name));
  sheet("Your routine", `${field("impname", "Name", r.title)}
    <p class="small muted">${r.days.length} day${r.days.length === 1 ? "" : "s"} a week${news ? ` · ${news} lift${news === 1 ? "" : "s"} new to Spotter, saved as your own` : ""}. Check it over. You can change anything later with Edit plan.</p>
    ${r.days.map((d, i) => `<div class="impday"><b>${WN[W[at[i]]]} · ${esc(d.title)}</b>${d.lifts.map((x) => `<div class="impx"><span class="grow">${esc(x.exercise ? ex(x.exercise).name : x.name)}${x.exercise && x.name.toLowerCase() !== ex(x.exercise).name.toLowerCase() ? `<span class="small muted"> (${esc(x.name)})</span>` : ""}${x.superset ? ` <span class="small muted">superset ${x.superset}</span>` : ""}</span><span class="small">${x.sets} × ${x.reps[0] === x.reps[1] ? x.reps[0] : x.reps[0] + "–" + x.reps[1]}${x.seconds ? " sec" : ""}</span>${x.exercise ? "" : pill("New", "plain")}</div>`).join("")}</div>`).join("")}
    ${r.notes ? `<p class="small muted mt"><b>Coach:</b> ${esc(r.notes)}</p>` : ""}
    ${avoid.length ? `<p class="small mt"><b>On your no-go list:</b> ${esc(avoid.join(", "))}. They're kept because they're in your routine. Swap them in Edit plan if you want.</p>` : ""}
    <button type="button" class="tp-btn tp-ghost tp-sm mt" data-act="${IMP.from === "logs" ? "fromLogsAsk" : "importAsk"}">Not right? ${IMP.from === "logs" ? "Pick again" : "Try again"}</button>
    <div class="acts"><button class="tp-btn tp-ghost" data-act="impSave">Save for later</button><button class="tp-btn" data-act="impStart">Start it</button></div>`);
}
function keep() {
  const tpl = buildTemplate(IMP.r, val("impname"), true);
  const p = touch({ id: uid(), slug: tpl.slug, version: 1, title: tpl.title, focus: tpl.focus, weeks: tpl.weeks, days_per_week: tpl.days_per_week, template: tpl });
  S.programs.push(p); save();
  IMP.files = []; IMP.text = "";
  return p;
}
ACT.impSave = () => { const p = keep(); closeSheet(); render(); toast(`Saved ${p.title}. It's under Find a plan.`); };
ACT.impStart = () => {
  if (S.activities.some((a) => !a.ended_at && a.domain === "strength")) return toast("Finish the session you have open first");
  const p = keep(); startBlock(p.template, { programId: p.id }); save(); closeSheet(); go("today"); toast(`${p.title} started`);
};
