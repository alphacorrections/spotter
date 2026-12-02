// Coach: what you are training for, what the app has noticed, the eating
// target, and plain-language explanations of every term the app uses.
import { S, touch, touchMe, save, uid, ymd, daysBetween, activeBlock, isKg } from "./store.js";
import { ACT, VIEWS, go, render, backTop, sect, row, note, icon, esc, pill, sheet, closeSheet, toast, field, val, numVal } from "./ui.js";
import { stalls, deload, gap } from "./train.js";
import { FOCUS, PHASE, GLOSSARY } from "./words.js";
import { estimateMaintenance, restingKcal, calorieTarget, adjustMaintenance } from "../engine/nutrition.mjs";

export function currentTarget() {
  const today = ymd();
  return S.nutrition.filter((n) => n.effective_from <= today).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] || null;
}
export function latestWeight() {
  const w = S.body.filter((b) => b.kind === "weight").sort((a, b) => b.measured_on.localeCompare(a.measured_on))[0];
  return w ? { value: w.value, unit: w.unit, on: w.measured_on } : null;
}
const toLb = (w) => (w.unit === "kg" ? w.value * 2.2046 : w.value);

/** After two weeks of weigh-ins, is the scale moving the way the phase expects? */
function scaleCheck(n) {
  const ws = S.body.filter((b) => b.kind === "weight" && b.measured_on >= n.effective_from).sort((a, b) => a.measured_on.localeCompare(b.measured_on));
  if (ws.length < 4) return null;
  const days = daysBetween(ws[0].measured_on, ws[ws.length - 1].measured_on);
  if (days < 14) return null;
  const weeklyPct = (((toLb(ws[ws.length - 1]) - toLb(ws[0])) / toLb(ws[0])) * 100) / (days / 7);
  return { weeklyPct, ...adjustMaintenance({ phase: n.phase, maintenanceKcal: n.maintenance_kcal, weeklyPct }) };
}

VIEWS.coach = () => {
  const b = activeBlock(), focus = b?.focus || S.me.settings.focus;
  let h = backTop("Coach", "What the app is doing, and why", "goToday");
  if (focus) {
    h += `<div class="glass hero tp-rise"><div class="label">You are training for</div><div class="heroT">${esc(FOCUS[focus].name)}</div><div class="small muted">${esc(FOCUS[focus].how)}</div></div>`;
  }
  h += `<button class="tp-btn tp-block" data-act="goAsk">${icon("spark")} Ask Coach a question</button>`;
  const d = deload(), stuck = stalls(), g = gap();
  const flags = [];
  if (g.text) flags.push(`<b>Welcome back.</b> ${esc(g.text)}`);
  if (d.due) flags.push(`<b>Take an easy week.</b> ${esc(d.reasons.join(", and "))}. Keep the same exercises and weights, do two thirds of the sets, and stop every set well short of failure. One week, then back to normal.<br><button class="tp-btn tp-sm mt" data-act="easyAsk">Start an easy week</button>`);
  // One card for all of them: the advice is the same, so say it once.
  if (stuck.length === 1) flags.push(`<b>${esc(stuck[0].name)} has levelled off.</b> No new best in three sessions, which is normal mid-block. Try one: drop the weight 10 percent and build the reps back up, add a set at the same weight, or leave it for a week.`);
  else if (stuck.length) flags.push(`<b>${stuck.length} lifts have levelled off.</b> No new best in three sessions on ${esc(stuck.slice(0, 3).map((e) => e.name).join(", "))}${stuck.length > 3 ? ` and ${stuck.length - 3} more` : ""}. That is normal mid-block, and more so on small lifts.<br><span class="small">Pick the one you care about most and try one thing: drop the weight 10 percent and build the reps back up, add a set at the same weight, or leave it for a week.${stuck.length >= 4 ? " This many at once often means you need an easier week, not six fixes." : ""}</span>`);
  h += sect("What the app has noticed");
  h += flags.length ? flags.map((f) => note(f)).join("") : `<div class="glass"><div class="empty">Nothing to flag. Keep beating last time by a rep.</div></div>`;

  const n = currentTarget();
  h += sect("Eating target", n ? `<button data-act="eatOpen">Change</button>` : "");
  if (n) {
    const chk = scaleCheck(n), ph = PHASE[n.phase];
    h += `<div class="glass pad"><div class="tp-stats mb0"><div class="tp-stat"><span>Calories a day</span><b>${n.target_kcal}</b></div><div class="tp-stat"><span>Protein</span><b>${n.protein_g} g</b></div><div class="tp-stat"><span>Phase</span><b>${esc(ph.name)}</b></div></div>
      <button class="tp-btn tp-block mt" data-act="goEat">How to eat it: meals, a sample day, tips</button>
      <p class="small muted mt">Protein: ${S.me.settings.protein_g ? "your own number, the same in every phase." : PROTEIN_WHY[n.phase] || ""}</p>
      <p class="small muted mt">${esc(ph.scale)} Maintenance is set at ${n.maintenance_kcal}${n.maintenance_source === "estimated" ? ", an estimate" : ""}. Log your weight a few times a week and the app checks this number after two weeks.</p>
      ${chk && chk.reason ? `<div class="liftnote hi"><b>The ${esc(chk.reason)}.</b> Your weight is moving ${chk.weeklyPct >= 0 ? "+" : ""}${chk.weeklyPct.toFixed(2)} percent a week.<br><button class="tp-btn tp-sm mt" data-act="eatAdjust" data-m="${chk.maintenanceKcal}">Update the target</button></div>` : chk ? `<p class="small okt">On track: ${chk.weeklyPct >= 0 ? "+" : ""}${chk.weeklyPct.toFixed(2)} percent a week.</p>` : ""}</div>`;
  } else {
    h += `<div class="glass"><div class="empty">Cutting, bulking or holding steady? Get one calorie number and one protein number. No food logging.<br><button class="tp-btn tp-sm" data-act="eatOpen">Set an eating target</button></div></div>`;
  }
  h += sect("What the words mean") + `<div class="glass">` + GLOSSARY.map(([t], i) => row({ tile: icon("info"), title: t, act: "gloss", data: { i } })).join("") + `</div>`;
  return h;
};
ACT.gloss = (d) => { const [t, body] = GLOSSARY[+d.i]; sheet(t, `<p>${esc(body)}</p><div class="acts"><button class="tp-btn" data-close>Got it</button></div>`); };

// ---------------------------------------------------------------- eating target
const EAT = { phase: "maintain", know: "yes" };
ACT.eatOpen = () => {
  const n = currentTarget(), w = latestWeight(), me = S.me;
  EAT.phase = n?.phase || "maintain"; EAT.know = n && n.maintenance_source !== "estimated" ? "yes" : n ? "no" : "yes";
  const age = me.birth_year ? new Date().getFullYear() - me.birth_year : "";
  const hIn = me.height_cm ? Math.round(me.height_cm / 2.54) : null;
  sheet("Eating target", `<label class="tp-label">Phase</label>
    <div class="seg" id="eatphase">${Object.entries(PHASE).map(([k, p]) => `<button type="button" data-v="${k}" class="${k === EAT.phase ? "on" : ""}">${p.name}</button>`).join("")}</div>
    <label class="tp-label">Maintenance calories</label>
    <div class="seg" id="eatknow"><button type="button" data-act="eatKnow" data-v="yes" class="${EAT.know === "yes" ? "on" : ""}">I know mine</button><button type="button" data-act="eatKnow" data-v="no" class="${EAT.know === "no" ? "on" : ""}">Estimate it</button></div>
    <div id="eatyes"${EAT.know === "yes" ? "" : " hidden"}>${field("eatm", "Calories a day that hold your weight steady", n && n.maintenance_source !== "estimated" ? n.maintenance_kcal : "", "e.g. 2800", "text", "numeric")}</div>
    <div id="eatno"${EAT.know === "no" ? "" : " hidden"}>
      <label class="tp-label">Sex, for the estimate</label><div class="seg" id="eatsex"><button type="button" data-v="male" class="${me.sex_for_estimate !== "female" ? "on" : ""}">Male</button><button type="button" data-v="female" class="${me.sex_for_estimate === "female" ? "on" : ""}">Female</button></div>
      ${isKg() ? `<div class="fgrid">${field("eatage", "Age", age, "", "text", "numeric")}${field("eatcm", "Height (cm)", me.height_cm || "", "175", "text", "decimal")}</div>`
        : `${field("eatage", "Age", age, "", "text", "numeric")}<label class="tp-label">Height</label><div class="fgrid htrow">${field("eatft", "Feet", hIn ? Math.floor(hIn / 12) : "", "5", "text", "numeric")}${field("eatin", "Inches", hIn ? hIn % 12 : "", "10", "text", "numeric")}</div><p class="small muted">For 5 foot 10, enter 5 and 10.</p>`}
      <label class="tp-label">Day to day, outside training</label><div class="seg" id="eatact">${[["sedentary", "Desk"], ["light", "Some"], ["moderate", "Active"], ["very", "Very"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${(me.activity_level || "moderate") === v ? "on" : ""}">${l}</button>`).join("")}</div>
    </div>
    ${field("eatw", `Bodyweight (${me.units})`, w ? w.value : "", "", "text", "decimal")}
    <label class="tp-label">Protein</label>
    <div class="seg" id="eatprot"><button type="button" data-act="eatProt" data-v="app" class="${me.settings.protein_g ? "" : "on"}">App sets it</button><button type="button" data-act="eatProt" data-v="mine" class="${me.settings.protein_g ? "on" : ""}">I set it</button></div>
    <p class="small muted mt" id="eatprotapp"${me.settings.protein_g ? " hidden" : ""}>1 g per lb of bodyweight on a cut or recomp, to protect muscle while calories are low. 0.8 g per lb on maintain or bulk, which covers growth when you are eating enough.</p>
    <div id="eatprotmine"${me.settings.protein_g ? "" : " hidden"}>${field("eatprotg", "Grams of protein a day, in every phase", me.settings.protein_g || "", "e.g. 220", "text", "numeric")}</div>
    <p class="small muted mt">A starting point, not medical advice. The number is checked against your weigh-ins after two weeks and never goes below your estimated resting needs.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="eatSave">Get my target</button></div>`);
};
ACT.eatProt = (d, el) => { [].forEach.call(el.parentNode.children, (x) => x.classList.toggle("on", x === el)); document.getElementById("eatprotapp").hidden = d.v !== "app"; document.getElementById("eatprotmine").hidden = d.v !== "mine"; };
const PROTEIN_WHY = { cut: "1 g per lb: higher on a cut, to protect muscle while calories are low.", recomp: "1 g per lb: higher on a recomp, since you are eating a little under maintenance.", maintain: "0.8 g per lb: enough to hold and build muscle when you are eating at maintenance.", bulk: "0.8 g per lb: covers growth on a bulk. The extra calories do the rest." };
ACT.eatKnow = (d) => { EAT.know = d.v; document.getElementById("eatyes").hidden = d.v !== "yes"; document.getElementById("eatno").hidden = d.v !== "no"; };
const segVal = (id) => document.querySelector(`#${id} .on`)?.getAttribute("data-v");
function writeTarget(phase, maintenance, source, weightLb, floor) {
  const t = calorieTarget({ phase, maintenanceKcal: maintenance, weightLb, restingKcal: floor });
  if (S.me.settings.protein_g) t.proteinG = S.me.settings.protein_g;   // your own number wins in every phase
  const today = ymd(), same = S.nutrition.find((x) => x.effective_from === today);
  const rowN = Object.assign(same || { id: uid() }, { effective_from: today, phase, maintenance_kcal: Math.round(maintenance), maintenance_source: source, target_kcal: t.targetKcal, protein_g: t.proteinG });
  if (!same) S.nutrition.push(rowN);
  touch(rowN);
  const b = activeBlock();
  if (b) { b.nutrition_phase = phase; touch(b); }
  return t;
}
ACT.eatSave = () => {
  const me = S.me, phase = segVal("eatphase"), w = numVal("eatw");
  if (!w) return toast("Enter your bodyweight");
  const weightLb = isKg() ? w * 2.2046 : w, weightKg = isKg() ? w : w / 2.2046;
  let maintenance, source, floor = null;
  if (EAT.know === "yes") {
    maintenance = numVal("eatm"); source = "entered";
    if (!maintenance || maintenance < 1000 || maintenance > 7000) return toast("Enter maintenance calories, between 1000 and 7000");
  } else {
    const age = numVal("eatage"), cm = isKg() ? numVal("eatcm") : ((numVal("eatft") || 0) * 12 + (numVal("eatin") || 0)) * 2.54;
    if (!age || age < 18 || age > 100) return toast("Enter your age (18 or over)");
    if (!cm || cm < 120 || cm > 230) return toast("Enter your height");
    me.sex_for_estimate = segVal("eatsex"); me.birth_year = new Date().getFullYear() - age; me.height_cm = Math.round(cm * 10) / 10; me.activity_level = segVal("eatact");
    const person = { sex: me.sex_for_estimate, weightKg, heightCm: cm, age, activity: me.activity_level };
    maintenance = estimateMaintenance(person); floor = restingKcal(person); source = "estimated";
    touchMe();
  }
  const last = latestWeight();
  if (!last || last.on !== ymd() || last.value !== w) {
    const same = S.body.find((x) => x.kind === "weight" && x.measured_on === ymd());
    const rowB = Object.assign(same || { kind: "weight", measured_on: ymd() }, { value: w, unit: me.units });
    if (!same) S.body.push(rowB);
    touch(rowB);
  }
  const own = segVal("eatprot") === "mine" ? numVal("eatprotg") : null;
  if (segVal("eatprot") === "mine" && (!own || own < 40 || own > 400)) return toast("Enter your protein in grams, between 40 and 400");
  me.settings.protein_g = own ? Math.round(own) : null; touchMe();
  const t = writeTarget(phase, maintenance, source, weightLb, floor);
  closeSheet(); render();
  toast(`${t.targetKcal} calories, ${t.proteinG} g protein`);
};
ACT.eatAdjust = (d) => {
  const n = currentTarget(), w = latestWeight();
  writeTarget(n.phase, +d.m, "adjusted", w ? toLb(w) : 180, null);
  render(); toast("Target updated from your weigh-ins");
};
