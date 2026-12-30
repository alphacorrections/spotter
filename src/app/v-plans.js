// Plans: the block you are running, the library to pick from, and the editor
// that lets you change anything about a plan once it is yours.
import { S, touch, save, uid, ex, allExercises, templates, template, activeBlock, openSession, nice, gear , ymd, touchMe } from "./store.js";
import { ACT, CHG, VIEWS, R, go, render, top, backTop, sect, row, note, icon, esc, pill, sheet, closeSheet, toast, chips, field, val } from "./ui.js";
import { startBlock, endBlock, resumeBlock, pos, phaseForWeek, nextSession, SIZES, sizeName, hasSizes, sizePlan, sizeFacts, resizeBlock, isCustom, ensureSize, isNoGo, reorderDays, sessionOf, setPlace , easyWeek, startEasyWeek, endEasyWeek , STYLES, hasStyles, styleOf, setStyle , REST_MODES } from "./train.js";
import { FOCUS, TECH, EQUIPMENT } from "./words.js";
import { openPicker } from "./v-log.js";
import { currentTarget } from "./v-coach.js";

const F = { focus: "all" };
const eqName = (k) => (EQUIPMENT.find(([v]) => v === k) || [k, k])[1];
function missing(t) { const have = gear(); return have ? (t.equipment || []).filter((e) => !have.includes(e)) : []; }
// Seven days means "every day": the 6-day lifting plans fit, with the seventh left for other training.
const dayFit = (t) => !S.me.days_per_week || t.days_per_week === Math.min(6, S.me.days_per_week);
function fits(t) { return dayFit(t) && !missing(t).length && (!S.me.settings.focus || t.focus === S.me.settings.focus); }
const allPlans = () => S.programs.map((p) => ({ ...p.template, mine: p.id })).concat(templates);

export function recommended() {
  const want = S.me.settings.focus, days = Math.min(6, S.me.days_per_week || 3);
  return templates.map((t) => ({ t, score: (want && t.focus === want ? 10 : 0) - Math.abs(t.days_per_week - days) * 2 - missing(t).length * 3 - (t.author === "Kevin" ? 1 : 0) }))
    .sort((a, b) => b.score - a.score)[0].t;
}

VIEWS.plans = () => {
  const b = activeBlock();
  let h = top("Plans", b ? "What you are running, and what else there is" : "Pick what you train for");
  if (b) {
    ensureSize(b, template(b.program_slug));
    const p = pos(b), wk = Math.min(p.week, b.plan.weeks), len = b.plan.rotation.length;
    const pct = Math.min(100, Math.round((b.position / (b.plan.weeks * len)) * 100));
    h += `<div class="glass hero tp-rise"><div class="label">Running now</div><div class="heroT">${esc(b.title)}</div>
      <div class="small muted">Week ${wk} of ${b.plan.weeks} · ${esc(phaseForWeek(b.plan, wk).name)} · ${esc(FOCUS[b.focus].name)}${b.plan.size ? " · " + sizeName(b.plan.size) + (isCustom(b, template(b.program_slug)) ? ", customized" : "") : ""}</div>
      <div class="bar" style="margin-top:12px"><i style="width:${pct}%"></i></div>
      <div class="flex mt"><button class="tp-btn tp-sm" data-act="editPlan">Edit plan</button>${template(b.program_slug) && hasSizes(template(b.program_slug)) ? `<button class="tp-btn tp-ghost tp-sm" data-act="sizeAsk">Size</button>` : ""}${hasStyles(b.plan) ? `<button class="tp-btn tp-ghost tp-sm" data-act="styleAsk">Phases</button>` : ""}<button class="tp-btn tp-ghost tp-sm" data-act="orderAsk">Day order</button><button class="tp-btn tp-ghost tp-sm" data-act="placeAsk">Week and day</button>${easyWeek(b) ? "" : `<button class="tp-btn tp-ghost tp-sm" data-act="easyAsk">Easy week</button>`}<button class="tp-btn tp-ghost tp-sm" data-act="planDetail" data-id="${b.id}" data-block="1">See it all</button><button class="tp-btn tp-ghost tp-sm" data-act="endAsk" data-id="${b.id}">End</button></div>
      <button class="tp-btn tp-ghost tp-block mt" data-act="goAsk" data-q="Change my plan: ">${icon("spark")} Ask Coach to change it</button></div>`;
  }
  const old = S.blocks.filter((x) => x.status !== "active").sort((a, c) => (c.started_on || "").localeCompare(a.started_on || "")).slice(0, 5);
  if (old.length) {
    h += sect("Earlier blocks") + `<div class="glass">` + old.map((x) => row({ tile: icon("calendar"), title: x.title, sub: `${x.status === "done" ? "Finished" : "Paused"} · started ${nice(x.started_on)}`, act: "resumeAsk", data: { id: x.id }, chev: false, right: pill(x.status === "done" ? "Done" : "Paused", x.status === "done" ? "ok" : "plain") })).join("") + `</div>`;
  }
  h += `<button class="tp-btn tp-ghost tp-block mt" data-act="importAsk">${icon("camera")} Import the routine you already do</button>`;
  h += `<button class="tp-btn tp-ghost tp-block mt" data-act="fromLogsAsk">${icon("list")} Build a plan from workouts you've logged</button>`;
  h += sect("Find a plan") + chips("planFocus", [["all", "All"], ["hypertrophy", "Hypertrophy"], ["strength", "Strength"], ["maintain", "Maintain"], ["general", "Just move"]], F.focus);
  const list = allPlans().filter((t) => F.focus === "all" || t.focus === F.focus);
  h += `<div class="glass mt">` + list.map((t) => row({
    tile: String(t.days_per_week), title: t.title, sub: `${t.days_per_week} days a week · ${t.weeks} weeks · ${FOCUS[t.focus].name}${hasSizes(t) ? " · 3 sizes" : ""}`,
    act: "planDetail", data: { id: t.mine || t.slug }, right: t.mine ? pill("Yours", "plain") : fits(t) ? pill("Fits you", "ok") : "",
  })).join("") + `</div>`;
  h += note(`<b>Every plan comes in three sizes.</b> Starter is the essentials, Standard is the plan as written, Full adds extra work. Pick one when you start and change it any time.<br><br><b>Every plan can be changed.</b> Start one, then use Edit plan to swap lifts, change sets and reps, or add your own. Mid-session swaps work too.`);
  return h;
};
ACT.planFocus = (d) => { F.focus = d.v; render(); };

// Size picker: Starter, Standard, Full. Shows what each one costs in lifts and time.
const PS = { size: 2, id: null };
function stylePick(cur, act) {
  return `<div class="sizes">` + STYLES.map(([v, name, why]) => `<button type="button" class="sizeopt${v === cur ? " on" : ""}" data-act="${act}" data-v="${v}" aria-pressed="${v === cur}"><b>${name}</b><em>${why}</em></button>`).join("") + `</div>`;
}
const startTop = (t) => (hasSizes(t) ? sect("How much work") + sizePick(t, PS.size, "planSize") : "") + (hasStyles(t) ? sect("How the weeks run") + stylePick(PS.style, "planStyle") : "");
function sizePick(t, cur, act) {
  return `<div class="sizes">` + SIZES.map(([n, name, why]) => { const f = sizeFacts(t, n); return `<button type="button" class="sizeopt${n === cur ? " on" : ""}" data-act="${act}" data-v="${n}" aria-pressed="${n === cur}"><b>${name}</b><span>${f.lifts} lifts a day · about ${f.minutes} min</span><em>${why}</em></button>`; }).join("") + `</div>`;
}
function planBody(t0, size) {
  const t = size && hasSizes(t0) ? sizePlan(t0, size) : t0;
  const miss = missing(t);
  return `<p class="muted">${esc(t.summary || "")}</p>
    <div class="kv"><span>Goal</span><b>${esc(FOCUS[t.focus].name)}</b></div>
    <div class="kv"><span>Schedule</span><b>${t.days_per_week} days a week, ${t.weeks} weeks</b></div>
    <div class="kv"><span>Needs</span><b>${esc((t.equipment || []).map(eqName).join(", ") || "Nothing")}</b></div>
    ${miss.length ? `<p class="small warnt">Your equipment list is missing: ${esc(miss.map(eqName).join(", "))}. You can swap those lifts as you go.</p>` : ""}
    <p class="small muted mt">${esc(FOCUS[t.focus].how)}</p>` +
    t.sessions.map((s) => sect(s.title + (s.subtitle ? " · " + s.subtitle : "")) + `<div class="deep">` + s.slots.map((sl) => {
      const first = Object.values(sl.reps)[0], sets = sl.sets ?? t.roles?.[sl.role]?.sets ?? 3;
      const reps = Array.isArray(first) ? `${first[0]}–${first[1]}` : first === "amrap" ? "to failure" : "";
      return `<div class="kv"><span>${esc(sl.display_name || ex(sl.exercise).name)}${sl.intensifier ? ` <em class="small muted">+ ${esc(TECH[sl.intensifier.type].name.toLowerCase())}</em>` : ""}</span><b>${sets} × ${reps}</b></div>`;
    }).join("") + `</div>`).join("");
}
ACT.planDetail = (d) => {
  if (d.block) { const b = S.blocks.find((x) => x.id === d.id); return sheet(b.title, planBody(b.plan) + `<div class="acts"><button class="tp-btn" data-close>Close</button></div>`); }
  const t = allPlans().find((x) => (x.mine || x.slug) === d.id);
  const b = activeBlock();
  PS.id = d.id; PS.size = t.size || 2; PS.style = "phased";
  sheet(t.title, `<div id="planbody">${startTop(t)}${planBody(t, PS.size)}</div>` + (b ? `<p class="small muted mt">Starting this pauses ${esc(b.title)}. It stays in your list and you can go back to it.</p>` : "") +
    `<div class="acts"><button class="tp-btn tp-ghost" data-close>Not now</button><button class="tp-btn" data-act="planStart" data-id="${esc(d.id)}">Start this plan</button></div><div class="acts"><button class="tp-btn tp-ghost tp-sm" data-act="planWeekAsk" data-id="${esc(d.id)}">Already part-way through it?</button></div>`);
};
ACT.planSize = (d) => {
  PS.size = +d.v; const t = allPlans().find((x) => (x.mine || x.slug) === PS.id), el = document.getElementById("planbody");
  el.innerHTML = startTop(t) + planBody(t, PS.size);
};
ACT.planStyle = (d) => { PS.style = d.v; const t = allPlans().find((x) => (x.mine || x.slug) === PS.id), el = document.getElementById("planbody"); el.innerHTML = startTop(t) + planBody(t, PS.size); };
// On a running plan: switch how the remaining weeks run. Nothing logged changes.
ACT.styleAsk = () => {
  const b = activeBlock(); if (!b || !hasStyles(b.plan)) return;
  sheet("How the weeks run", `<p class="small muted">Both build muscle about equally. The heavy phase adds strength and variety; straight keeps you in the higher rep ranges. Switching changes the weeks ahead, not what you've logged.</p>${stylePick(styleOf(b.plan), "styleDo")}<div class="acts"><button class="tp-btn tp-ghost" data-close>Close</button></div>`);
};
ACT.styleDo = (d) => { const b = activeBlock(); setStyle(b, d.v); closeSheet(); render(); toast(d.v === "straight" ? "Straight hypertrophy: same reps and finishers all the way" : "Build, then heavy: weeks 5 to 8 go heavier"); };
// Where you are in the plan: the week, and the day that is up next. For when life got in the way and the app has drifted.
const PL = { week: 1, index: 0 };
function placeBody() {
  const b = activeBlock(), rot = b.plan.rotation;
  const done = (key) => S.activities.some((a) => a.block_id === b.id && a.week === PL.week && a.session_key === key && a.ended_at);
  return `<label class="tp-label">Week</label><div class="chips">${Array.from({ length: b.plan.weeks }, (_, i) => `<button type="button" class="chip${PL.week === i + 1 ? " on" : ""}" data-act="placeWeek" data-v="${i + 1}">${i + 1}</button>`).join("")}</div>
    <label class="tp-label">Up next</label><div class="glass">${rot.map((e, i) => { if (!e.session) return ""; const s = sessionOf(b, e.session), d = done(e.session);
      return `<button type="button" class="tp-row${PL.index === i ? " picked" : ""}" data-act="placeDay" data-i="${i}" aria-pressed="${PL.index === i}"><span class="tp-tile">${PL.index === i ? icon("check", 2.6) : rot.slice(0, i + 1).filter((x) => x.session).length}</span><span class="tp-t"><b>${esc(s.title)}</b><span>${d ? "Already done in week " + PL.week : esc(s.subtitle || "")}</span></span></button>`; }).join("")}</div>`;
}
ACT.placeAsk = () => {
  const b = activeBlock(); if (!b) return;
  const p = pos(b), len = b.plan.rotation.length, first = b.plan.rotation.findIndex((e) => e.session);
  const nx = b.plan.rotation.findIndex((e, i) => i > p.index && e.session);   // none left this week: the first day
  PL.week = Math.min(p.week, b.plan.weeks); PL.index = b.plan.rotation[p.index]?.session ? p.index : nx >= 0 ? nx : first;
  const canNext = p.week < b.plan.weeks;
  sheet("Where you are", `<p class="small muted">Tell the app which week you are in and which day is next. Use it when a week got away from you. Nothing you logged changes.</p>
    ${canNext ? `<button class="tp-btn tp-block" data-act="placeFresh" data-w="${p.week + 1}" data-i="${first}">Start week ${p.week + 1} fresh, from ${esc(sessionOf(b, b.plan.rotation[first].session).title)}</button><p class="small muted mt">Or set it yourself:</p>` : ""}
    <div id="placebody">${placeBody()}</div>
    <div class="acts"><button class="tp-btn tp-ghost" data-act="orderAsk">Change day order</button><button class="tp-btn" data-act="placeSave">Save</button></div>`);
};
const placeRedraw = () => { document.getElementById("placebody").innerHTML = placeBody(); };
ACT.placeWeek = (d) => { PL.week = +d.v; placeRedraw(); };
ACT.placeDay = (d) => { PL.index = +d.i; placeRedraw(); };
function placeDo(week, index) {
  if (openSession()) return toast("Finish the session you have open first");
  const b = activeBlock(); if (!b.plan.rotation[index]?.session) return toast("Pick the day that is up next");
  if (!setPlace(b, week, index)) return toast("That could not be saved");
  closeSheet(); render(); toast(`Week ${week}. Up next: ${sessionOf(b, b.plan.rotation[index].session).title}`);
}
ACT.placeSave = () => placeDo(PL.week, PL.index);
ACT.placeFresh = (d) => placeDo(+d.w, +d.i);
// ---- Easy week: a planned deload. Pick how long, and where the plan picks up after.
const EW = { to: "", week: 1 };
const satAfter = () => { const d = new Date(); d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)); return ymd(d); };
function easyBody() {
  const b = activeBlock(), wk = Math.min(pos(b).week, b.plan.weeks), sat = satAfter(), seven = ymd(new Date(Date.now() + 6 * 864e5));
  const weeks = [[wk, `Week ${wk}, where you are`]].concat(wk > 1 ? [[1, "Week 1, the whole block again"]] : []).concat(wk < b.plan.weeks ? [[wk + 1, `Week ${wk + 1}, the next one`]] : []);
  return `<label class="tp-label">Until</label>${chips("easyTo", [[sat, "Saturday " + nice(sat)], [seven, "7 days, to " + nice(seven)]], EW.to)}
    <label class="tp-label">Then start fresh at</label>${chips("easyWeekPick", weeks.map(([w, l]) => [String(w), l]), String(EW.week))}`;
}
ACT.easyAsk = () => {
  const b = activeBlock(); if (!b) return toast("Start a plan first");
  if (easyWeek(b)) return toast("You are already in an easy week");
  EW.to = satAfter(); EW.week = Math.min(pos(b).week, b.plan.weeks);
  sheet("Easy week", `<p class="small muted">A deload. Same lifts, a third fewer sets, last time's weights, and every set stops well short of failure. Sessions this week don't set your targets, so nothing goes backwards. Your history stays as it is.</p>
    <div id="easybody">${easyBody()}</div>
    <p class="small muted mt"><b>Training around pain?</b> Skip any lift that hurts, or add it to your no-go list in Settings so swaps avoid it. Sharp pain, pain that lasts more than a week or two, or swelling is worth getting checked.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="easyDo">Start easy week</button></div>`);
};
ACT.easyTo = (d) => { EW.to = d.v; document.getElementById("easybody").innerHTML = easyBody(); };
ACT.easyWeekPick = (d) => { EW.week = +d.v; document.getElementById("easybody").innerHTML = easyBody(); };
ACT.easyDo = () => {
  if (openSession()) return toast("Finish the session you have open first");
  const b = activeBlock(); if (!startEasyWeek(b, EW.to, { week: EW.week })) return toast("That could not be saved");
  closeSheet(); render(); toast(`Easy week until ${nice(EW.to)}. Week ${EW.week} after.`);
};
ACT.easyEnd = () => {
  if (openSession()) return toast("Finish the session you have open first");
  const b = activeBlock(), w = (b.plan.deloads || []).find((x) => !x.ended); if (!w) return;
  endEasyWeek(b, true); render(); toast(`Easy week ended. Week ${w.resume.week} is up.`);
};
// Change the order of the days in your week.
const OD = { order: [] };
function orderList() {
  const b = activeBlock(), rot = b.plan.rotation;
  return OD.order.map((ri, i) => { const e = rot[ri], s = e.session ? sessionOf(b, e.session) : null;
    return `<div class="tp-row static"><span class="tp-tile">${i + 1}</span><span class="tp-t"><b>${esc(s ? s.title : "Rest day")}</b>${s && s.subtitle ? `<span>${esc(s.subtitle)}</span>` : ""}</span>
      <button class="ibtn sm" data-act="orderMove" data-i="${i}" data-d="-1" aria-label="Move up"${i === 0 ? " disabled" : ""}>${icon("up")}</button><button class="ibtn sm" data-act="orderMove" data-i="${i}" data-d="1" aria-label="Move down"${i === OD.order.length - 1 ? " disabled" : ""}>${icon("down")}</button></div>`; }).join("");
}
ACT.orderAsk = () => {
  const b = activeBlock(); OD.order = b.plan.rotation.map((_, i) => i);
  sheet("Order of your days", `<p class="small muted">Set the order you usually train in. It applies from now on. Days you already did this week stay done, and the next one up is the first you have not done.</p>
    <div class="glass" id="orderlist">${orderList()}</div>
    <p class="small muted mt">For a one-off change, leave this alone and use "Do a different day" on Today.</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="orderSave">Save order</button></div>`);
};
ACT.orderMove = (d) => { const i = +d.i, j = i + +d.d; if (j < 0 || j >= OD.order.length) return; [OD.order[i], OD.order[j]] = [OD.order[j], OD.order[i]]; document.getElementById("orderlist").innerHTML = orderList(); };
ACT.orderSave = () => {
  if (openSession()) return toast("Finish the session you have open first");
  const b = activeBlock(); if (!reorderDays(b, OD.order)) return toast("That order could not be saved");
  closeSheet(); render(); toast("Day order saved");
};
// Change the size of the plan you are running.
ACT.sizeAsk = () => {
  const b = activeBlock(), t = template(b.program_slug);
  if (!t || !hasSizes(t)) return toast("This plan has one size. Use Edit plan to add or remove lifts.");
  ensureSize(b, t);
  const custom = isCustom(b, t);
  sheet("How much work", `<p class="small muted">Changes the lifts in each day from your next session. Your history, your swaps and any lifts you added yourself all stay.</p>
    ${custom ? `<p class="small muted"><b>You have customized this plan.</b> It is closest to ${sizeName(b.plan.size)}. If you pick a size, lifts you removed that belong to it come back.</p>` : ""}${sizePick(t, b.plan.size || 0, "sizeDo")}
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Close</button></div>`);
};
ACT.sizeDo = (d) => {
  if (openSession()) return toast("Finish the session you have open first");
  const b = activeBlock(); resizeBlock(b, template(b.program_slug), +d.v); closeSheet(); render(); toast(`${b.title} is now ${sizeName(+d.v)}`);
};
ACT.planStart = (d) => {
  if (openSession()) return toast("Finish the session you have open first");
  const t = allPlans().find((x) => (x.mine || x.slug) === d.id);
  const tpl = { ...t }; delete tpl.mine;
  startBlock(tpl, { nutritionPhase: currentTarget()?.phase, programId: t.mine || null, size: PS.id === d.id ? PS.size : undefined, style: PS.id === d.id ? PS.style : undefined });
  closeSheet(); go("today"); toast(`${t.title} started`);
};
// Joining a plan you are already running elsewhere: pick the week, and sessions you logged for it count.
ACT.planWeekAsk = (d) => {
  const t = allPlans().find((x) => (x.mine || x.slug) === d.id);
  sheet("Which week are you on?", `<p class="muted">Start ${esc(t.title)} from the week you are really in. Your logged history sets the targets.</p>
    <div class="chips">${Array.from({ length: t.weeks }, (_, i) => `<button type="button" class="chip" data-act="planStartAt" data-id="${esc(d.id)}" data-w="${i + 1}">Week ${i + 1}</button>`).join("")}</div>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Never mind</button></div>`);
};
ACT.planStartAt = (d) => {
  if (openSession()) return toast("Finish the session you have open first");
  const t = allPlans().find((x) => (x.mine || x.slug) === d.id), w = +d.w;
  const tpl = { ...t }; delete tpl.mine;
  const b = startBlock(tpl, { nutritionPhase: currentTarget()?.phase, programId: t.mine || null, position: (w - 1) * tpl.rotation.length, size: PS.id === d.id ? PS.size : undefined, style: PS.id === d.id ? PS.style : undefined });
  const keys = tpl.sessions.map((x) => x.key), cut = new Date(Date.now() - 9 * 864e5).toISOString();
  let n = 0;
  for (const a of S.activities) if (!a.block_id && a.ended_at && a.week === w && keys.includes(a.session_key) && a.started_at >= cut) { a.block_id = b.id; touch(a); n++; }
  closeSheet(); go("today"); toast(`${t.title} started at week ${w}${n ? `. ${n} session${n === 1 ? "" : "s"} this week already counted` : ""}`);
};
ACT.runAgain = (d) => {
  const b = S.blocks.find((x) => x.id === d.id);
  startBlock(b.plan, { nutritionPhase: currentTarget()?.phase, programId: b.program_id });
  go("today"); toast("Block restarted at week 1. Your history carries over.");
};
ACT.endAsk = (d) => sheet("End this block?", `<p class="muted">It moves to Earlier blocks. Everything you logged stays, and you can resume it later.</p>
  <div class="acts"><button class="tp-btn tp-ghost" data-close>Keep going</button><button class="tp-btn tp-danger" data-act="endDo" data-id="${d.id}">End block</button></div>`);
ACT.endDo = (d) => { endBlock(S.blocks.find((x) => x.id === d.id), "paused"); closeSheet(); render(); };
ACT.resumeAsk = (d) => {
  const b = S.blocks.find((x) => x.id === d.id), cur = activeBlock();
  sheet(b.title, `<p class="muted">Pick up where you left off, at week ${Math.min(pos(b).week, b.plan.weeks)}.${cur ? ` This pauses ${esc(cur.title)}.` : ""}</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-act="runAgain" data-id="${b.id}" data-close>Restart at week 1</button><button class="tp-btn" data-act="resumeDo" data-id="${b.id}">Resume</button></div>`);
};
ACT.resumeDo = (d) => { const b = S.blocks.find((x) => x.id === d.id); if (pos(b).done) b.position = 0; resumeBlock(b); closeSheet(); go("today"); };

// ---------------------------------------------------------------- editor
const ED = { session: null, slot: null, open: null, block: null };   // open: which days are unfolded in the editor
const edBlock = () => S.blocks.find((x) => x.id === R.params.id) || activeBlock();
function edPhase(b) { return phaseForWeek(b.plan, Math.min(pos(b).week, b.plan.weeks)).key; }
function findSlot(b, key) { for (const s of b.plan.sessions) { const i = s.slots.findIndex((x) => x.key === key); if (i >= 0) return { s, i, slot: s.slots[i] }; } return null; }

VIEWS.editor = () => {
  const b = edBlock();
  if (!b) return backTop("Edit plan", "", "goPlans") + `<div class="glass"><div class="empty">No plan to edit yet.</div></div>`;
  const ph = edPhase(b), phName = b.plan.phases.find((p) => p.key === ph).name;
  let h = backTop("Edit plan", b.title, "goToday", `<button class="tp-btn tp-sm" data-act="goToday">Done</button>`) +
    note(`Changes are yours alone and apply from your next session. Rep ranges shown are for the current phase: <b>${esc(phName)}</b>. Tap a lift's name to swap it. Tap <b>primary</b> or <b>accessory</b> under a lift to switch it, and <b>superset</b> to pair it with another lift.`);
  // Days start folded, except the one that is up next, so the page is a short list you open as needed.
  if (ED.block !== b.id || !ED.open) { ED.block = b.id; const p = pos(b); ED.open = new Set([(!p.done && p.entry.session) || nextSession(b)?.session.key || b.plan.sessions[0].key]); }
  for (const s of b.plan.sessions) {
    const open = ED.open.has(s.key);
    h += `<div class="glass edday">` + row({ tile: icon("dumbbell"), title: s.title, sub: `${s.slots.length} lift${s.slots.length === 1 ? "" : "s"}${s.subtitle ? " · " + s.subtitle : ""}`, act: "edFold", data: { s: s.key }, chev: false, right: `<span class="edchev${open ? " open" : ""}">${icon("chev")}</span>` }) + `</div>`;
    if (!open) continue;
    h += `<div class="edopen"><div class="acts" style="justify-content:flex-end;margin:8px 0"><button class="tp-btn tp-ghost tp-sm" data-act="edAdd" data-s="${s.key}">+ Add a lift</button></div><div class="glass">`;
    s.slots.forEach((sl, i) => {
      const r = sl.reps[ph], sets = sl.sets ?? b.plan.roles?.[sl.role]?.sets ?? 3, ranged = Array.isArray(r);
      h += `<div class="edrow"><div class="edname"><button type="button" class="edlift" data-act="edSwap" data-k="${sl.key}" aria-label="Swap ${esc(sl.display_name || ex(sl.exercise).name)} for another lift"><b>${esc(sl.display_name || ex(sl.exercise).name)}</b>${icon("swap")}</button><span>${sl.role === "finisher" ? "finisher" + (sl.superset ? " · superset " + esc(sl.superset) : "") : `<button type="button" class="rolebtn" data-act="edRole" data-k="${sl.key}" aria-label="Change between primary and accessory">${icon("swap")}${esc(sl.role)}</button> <button type="button" class="rolebtn ssbtn${sl.superset ? " on" : ""}" data-act="edSuper" data-k="${sl.key}" aria-label="${sl.superset ? `In superset ${esc(sl.superset)}. Change` : "Put in a superset"}">${sl.superset ? "Superset " + esc(sl.superset) : "+ Superset"}</button>`}${r === "skip" ? " · not in this phase" : ""}</span></div>
        <div class="edctl"><label><span>Sets</span><input class="tp-input" inputmode="numeric" data-chg="edSets" data-k="${sl.key}" value="${sets}" aria-label="Sets"></label>
        ${ranged ? `<label><span>Reps from</span><input class="tp-input" inputmode="numeric" data-chg="edLow" data-k="${sl.key}" value="${r[0]}" aria-label="Lowest reps"></label><label><span>to</span><input class="tp-input" inputmode="numeric" data-chg="edHigh" data-k="${sl.key}" value="${r[1]}" aria-label="Highest reps"></label>` : `<span class="small muted grow">${r === "amrap" ? "To failure" : ""}</span>`}
        </div><div class="edbtns"><button class="ibtn sm" data-act="edMove" data-k="${sl.key}" data-d="-1" aria-label="Move up"${i ? "" : " disabled"}>${icon("up")}</button><button class="ibtn sm" data-act="edMove" data-k="${sl.key}" data-d="1" aria-label="Move down"${i < s.slots.length - 1 ? "" : " disabled"}>${icon("down")}</button>
        <button class="ibtn sm" data-act="edSwap" data-k="${sl.key}" aria-label="Change exercise">${icon("swap")}</button><button class="ibtn sm" data-act="edRemove" data-k="${sl.key}" aria-label="Remove">${icon("trash")}</button></div></div>`;
    });
    h += `</div></div>`;
  }
  h += `<button class="tp-btn tp-ghost tp-block mt" data-act="edSaveAs">Save as my own plan</button>`;
  return h;
};
const clampInt = (v, lo, hi, fallback) => { const n = parseInt(v, 10); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback; };
CHG.edSets = (v, d, el) => { const b = edBlock(), f = findSlot(b, d.k); f.slot.sets = clampInt(v, 1, 12, 3); el.value = f.slot.sets; touch(b); };
CHG.edLow = (v, d, el) => { const b = edBlock(), r = findSlot(b, d.k).slot.reps[edPhase(b)]; r[0] = clampInt(v, 1, r[1], r[0]); el.value = r[0]; touch(b); };
CHG.edHigh = (v, d, el) => { const b = edBlock(), r = findSlot(b, d.k).slot.reps[edPhase(b)]; r[1] = clampInt(v, r[0], 999, r[1]); el.value = r[1]; touch(b); };
// Primary or accessory. The role sets the default sets, rest and how hard to push, so switching it resets the set count to that role's.
ACT.edRole = (d) => {
  const b = edBlock(), f = findSlot(b, d.k), to = f.slot.role === "primary" ? "accessory" : "primary", r = b.plan.roles?.[to] || {};
  f.slot.role = to; delete f.slot.sets; touch(b); render();
  toast(`Now ${to === "primary" ? "a primary" : "an accessory"} lift: ${r.sets ?? 3} sets${r.rest_s ? `, ${r.rest_s >= 60 ? Math.round(r.rest_s / 6) / 10 + " min" : r.rest_s + " s"} rest` : ""}${r.effort?.text ? ". " + r.effort.text : ""}`);
};
ACT.edMove = (d) => { const b = edBlock(), f = findSlot(b, d.k), j = f.i + +d.d; if (j < 0 || j >= f.s.slots.length) return; f.s.slots.splice(j, 0, f.s.slots.splice(f.i, 1)[0]); touch(b); render(); };
ACT.edRemove = (d, el) => {
  if (el.dataset.sure !== "1") { el.dataset.sure = "1"; el.classList.add("sure"); return toast("Tap again to remove"); }
  const b = edBlock(), f = findSlot(b, d.k);
  f.s.slots.splice(f.i, 1); tidySupersets(f.s); touch(b); render();
};
// ---- Supersets: lifts in a day that run back to back, then you rest. Each group has a letter and needs two or more lifts.
const ssName = (sl) => sl.display_name || ex(sl.exercise).name;
/** Tidy a day's supersets: a letter with one lift left is dropped, and the letters run A, B, C from the top of the day. */
export function tidySupersets(s) {
  const n = {}, map = {};
  s.slots.forEach((x) => { if (x.superset) n[x.superset] = (n[x.superset] || 0) + 1; });
  let next = 0;
  s.slots.forEach((x) => {
    if (!x.superset) return;
    if (n[x.superset] < 2) { delete x.superset; return; }
    if (!map[x.superset]) map[x.superset] = String.fromCharCode(65 + next++);
  });
  s.slots.forEach((x) => { if (x.superset) x.superset = map[x.superset]; });
}
ACT.edSuper = (d) => {
  const b = edBlock(), f = findSlot(b, d.k), me = f.slot;
  const mates = me.superset ? f.s.slots.filter((x) => x.superset === me.superset && x.key !== me.key) : [];
  const others = f.s.slots.filter((x) => x.key !== me.key && x.role !== "finisher");
  sheet("Superset", `<p class="muted"><b>${esc(ssName(me))}</b> ${mates.length ? `is in superset ${esc(me.superset)} with ${esc(mates.map(ssName).join(" and "))}.` : "is on its own."} In a superset you do the lifts back to back, then rest.</p>` +
    (others.length ? `<div class="tp-sect"><span>${mates.length ? "Pair it with a different lift" : "Pair it with"}</span></div><div class="glass">` + others.map((x) => {
      const same = me.superset && x.superset === me.superset;
      return row({ tile: x.superset ? esc(x.superset) : icon("dumbbell"), title: ssName(x), sub: same ? "Already together" : x.superset ? `In superset ${x.superset}. Joins it` : "On its own",
        act: same ? null : "edPair", data: { k: me.key, w: x.key }, chev: false, right: same ? `<span class="tp-chev">${icon("check")}</span>` : "" });
    }).join("") + `</div>` : `<div class="glass"><div class="empty">Add another lift to this day first.</div></div>`) +
    (me.superset ? `<button class="tp-btn tp-ghost tp-block mt" data-act="edUnpair" data-k="${me.key}">Take it out of superset ${esc(me.superset)}</button>` : ""));
};
ACT.edPair = (d) => {
  const b = edBlock(), f = findSlot(b, d.k), s = f.s, me = f.slot, w = s.slots.find((x) => x.key === d.w);
  if (!w || w === me) return;
  // The lifts of a superset run back to back. Joining a group, this lift moves to the end of it.
  // Starting a new pair, this lift stays where it is and the other one moves to sit right after it.
  const joins = !!w.superset, mover = joins ? me : w;
  if (!joins) {   // a new group takes the first letter the day isn't using; tidySupersets then puts the letters in order
    const used = new Set(s.slots.map((x) => x.superset).filter(Boolean));
    let i = 0; while (used.has(String.fromCharCode(65 + i))) i++;
    w.superset = String.fromCharCode(65 + i);
  }
  me.superset = w.superset;
  s.slots.splice(s.slots.indexOf(mover), 1);
  const last = s.slots.reduce((a, x, i) => (x.superset === me.superset ? i : a), -1);
  s.slots.splice(last + 1, 0, mover);
  tidySupersets(s);
  touch(b); closeSheet(); render();
  toast(`Superset ${me.superset}: ${s.slots.filter((x) => x.superset === me.superset).map(ssName).join(" + ")}`);
};
ACT.edUnpair = (d) => {
  const b = edBlock(), f = findSlot(b, d.k);
  delete f.slot.superset; tidySupersets(f.s);
  touch(b); closeSheet(); render(); toast("Back on its own");
};
ACT.edSwap = (d) => { ED.slot = d.k; const f = findSlot(edBlock(), d.k); openPicker(`Swap ${f.slot.display_name || ex(f.slot.exercise).name}`, "edPick", { from: f.slot.exercise }); };
ACT.edFold = (d) => { if (ED.open.has(d.s)) ED.open.delete(d.s); else ED.open.add(d.s); render(); };
ACT.edPick = (d) => { const b = edBlock(), f = findSlot(b, ED.slot); f.slot.exercise = d.id; delete f.slot.display_name; delete f.slot.alternates; applyLoad(f.slot, d.id); touch(b); closeSheet(); render(); };
ACT.edAdd = (d) => { ED.session = d.s; openPicker("Add a lift", "edAddPick"); };
function applyLoad(slot, id) {
  const e = ex(id);
  if (e.load_type === "bodyweight") { slot.load = "bodyweight"; delete slot.increment; }
  else { delete slot.load; slot.increment = e.region === "lower" ? 10 : 5; }
  if (e.measure === "seconds") slot.measure = "seconds"; else delete slot.measure;
}
ACT.edAddPick = (d) => {
  const b = edBlock(), s = b.plan.sessions.find((x) => x.key === ED.session);
  const slot = { key: `${s.key}.x${uid().slice(0, 6)}`, role: "accessory", exercise: d.id, reps: Object.fromEntries(b.plan.phases.map((p) => [p.key, ex(d.id).measure === "seconds" ? [30, 60] : [8, 12]])) };
  applyLoad(slot, d.id);
  s.slots.push(slot); touch(b); closeSheet(); render();
};
// ---- Changes proposed by Ask Coach. Checked against the plan and the library, shown to you, and only then applied.
const SIZE_OK = (b) => { const t = template(b.program_slug); return t && hasSizes(t) ? t : null; };
/** One line per proposed change: what it would do, and whether it can be done. */
const DAYNAME = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
/** The rest day a new day would take: the one on the weekday asked for, or else the first. -1 when there is none. */
const restFor = (b, weekday) => { const r = b.plan.rotation, i = r.findIndex((e) => e.rest && e.suggested_weekday === weekday); return i >= 0 ? i : r.findIndex((e) => e.rest); };
/** One lift in a day, from what Coach asked for. Timed work (a plank, five easy minutes on a bike) is counted in seconds. */
function coachSlot(b, key, l, n) {
  const e = ex(l.exercise), secs = !!l.seconds || e.measure === "seconds", ok = Array.isArray(l.reps) && l.reps.length === 2 && l.reps.every((x) => Number.isFinite(+x) && +x >= 1 && +x <= (secs ? 1800 : 300)) && +l.reps[0] <= +l.reps[1];
  const r = ok ? [+l.reps[0], +l.reps[1]] : secs ? [30, 60] : [8, 12];
  const slot = { key: `${key}.x${uid().slice(0, 6)}`, role: n < 2 && !secs && l.role !== "accessory" ? "primary" : "accessory", exercise: l.exercise, reps: Object.fromEntries(b.plan.phases.map((p) => [p.key, r])) };
  if (Number.isInteger(+l.sets) && +l.sets >= 1 && +l.sets <= 8) slot.sets = +l.sets;
  applyLoad(slot, l.exercise);
  if (secs) { slot.measure = "seconds"; slot.load = "bodyweight"; delete slot.increment; }
  if (e.muscles && e.muscles[0]) slot.swap_tags = [e.muscles[0]];
  return slot;
}
export function describeChanges(b, changes) {
  const known = new Set(allExercises().map((e) => e.id)), out = [];
  const range = (r) => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isFinite(+n) && +n >= 1 && +n <= 300) && +r[0] <= +r[1];
  for (const c of (Array.isArray(changes) ? changes : []).slice(0, 12)) {
    const f = c.slot ? findSlot(b, String(c.slot)) : null, s = c.session ? b.plan.sessions.find((x) => x.key === c.session) : null, why = typeof c.why === "string" ? c.why.slice(0, 120) : "";
    const name = (id) => ex(id).name, at = f ? f.s.title : s ? s.title : "";
    let text = "", problem = "";
    if (c.op === "swap") { text = `${at}: ${f ? name(f.slot.exercise) : c.slot} → ${name(c.to)}`; problem = !f ? "that lift is not in your plan" : !known.has(c.to) ? "not a lift in the library" : isNoGo(c.to) ? "on your no-go list" : f.slot.exercise === c.to ? "already that lift" : ""; }
    else if (c.op === "remove") { text = `${at}: remove ${f ? name(f.slot.exercise) : c.slot}`; problem = !f ? "that lift is not in your plan" : f.s.slots.length <= 1 ? "a day needs at least one lift" : ""; }
    else if (c.op === "add") { text = `${at || c.session}: add ${name(c.exercise)}${c.sets ? `, ${c.sets} × ${range(c.reps) ? c.reps[0] + "–" + c.reps[1] : "8–12"}` : ""}`; problem = !s ? "that day is not in your plan" : !known.has(c.exercise) ? "not a lift in the library" : isNoGo(c.exercise) ? "on your no-go list" : s.slots.some((x) => x.exercise === c.exercise) ? "already in that day" : s.slots.length >= 12 ? "that day is full" : c.sets != null && !(+c.sets >= 1 && +c.sets <= 6) ? "sets out of range" : ""; }
    else if (c.op === "sets") { text = `${at}: ${f ? name(f.slot.exercise) : c.slot}, ${c.sets} sets${f ? ` (now ${f.slot.sets ?? b.plan.roles?.[f.slot.role]?.sets ?? 3})` : ""}`; problem = !f ? "that lift is not in your plan" : !(Number.isInteger(+c.sets) && +c.sets >= 1 && +c.sets <= 8) ? "sets out of range" : ""; }
    else if (c.op === "reps") { text = `${at}: ${f ? name(f.slot.exercise) : c.slot}, ${range(c.reps) ? c.reps[0] + "–" + c.reps[1] : "?"} reps`; problem = !f ? "that lift is not in your plan" : !range(c.reps) ? "reps out of range" : ""; }
    else if (c.op === "size") { text = `Change the plan size to ${sizeName(+c.size) || "?"}`; problem = !SIZE_OK(b) ? "this plan has one size" : ![1, 2, 3].includes(+c.size) ? "not a size" : ""; }
    else if (c.op === "style") { const nm = (STYLES.find((x) => x[0] === c.style) || [])[1]; text = `Run the plan as: ${nm || "?"}`; problem = !hasStyles(b.plan) ? "this plan has one way to run" : !nm ? "not an option" : styleOf(b.plan) === c.style ? "already set" : ""; }
    else if (c.op === "easy_week") {
      const to = String(c.until || ""), w = +c.resume_week || Math.min(pos(b).week, b.plan.weeks), ok = /^\d{4}-\d\d-\d\d$/.test(to) && to >= ymd() && to <= ymd(new Date(Date.now() + 13 * 864e5));
      text = `Easy week until ${ok ? nice(to) : to}, then start fresh at week ${w}`; problem = !ok ? "the end date must be within the next two weeks" : !(Number.isInteger(w) && w >= 1 && w <= b.plan.weeks) ? "not a week in this plan" : easyWeek(b) ? "an easy week is already running" : "";
    }
    else if (c.op === "place") {
      const ri = b.plan.rotation.findIndex((e) => e.session === c.session), ses = ri >= 0 ? b.plan.sessions.find((x) => x.key === c.session) : null;
      text = `Set your place to week ${c.week}, ${ses ? ses.title : c.session} up next`; problem = !ses ? "that day is not in your plan" : !(Number.isInteger(+c.week) && +c.week >= 1 && +c.week <= b.plan.weeks) ? "not a week in this plan" : "";
    }
    else if (c.op === "add_day") {
      const lines = Array.isArray(c.exercises) ? c.exercises.slice(0, 10) : [], ri = restFor(b, c.weekday), bad = lines.find((l) => !l || !known.has(l.exercise)), no = lines.find((l) => l && isNoGo(l.exercise));
      const day = ri >= 0 ? DAYNAME[b.plan.rotation[ri].suggested_weekday] || `day ${ri + 1}` : "";
      text = `New day${day ? " on " + day : ""}, in place of a rest day: ${String(c.title || "New day").slice(0, 40)}${lines.length && !bad ? " (" + lines.map((l) => name(l.exercise)).join(", ") + ")" : ""}`;
      problem = !lines.length ? "it has no lifts" : bad ? "one of its lifts is not in the library" : no ? `${name(no.exercise)} is on your no-go list` : ri < 0 ? "there is no rest day to put it on" : new Set(lines.map((l) => l.exercise)).size !== lines.length ? "a lift is listed twice" : "";
    }
    else if (c.op === "remove_day") { text = `Remove ${s ? s.title : c.session}. It becomes a rest day.`; problem = !s ? "that day is not in your plan" : b.plan.sessions.length <= 1 ? "a plan needs at least one day" : S.activities.some((a) => a.open && a.block_id === b.id && a.session_key === s.key) ? "you have that session open" : ""; }
    else if (c.op === "rename_day") { const t = String(c.title || "").trim().slice(0, 40); text = `Rename ${s ? s.title : c.session} to ${t || "?"}`; problem = !s ? "that day is not in your plan" : !t ? "no name given" : ""; }
    else if (c.op === "role") { text = `${at}: make ${f ? name(f.slot.exercise) : c.slot} ${c.role === "primary" ? "a main lift" : "an accessory"}`; problem = !f ? "that lift is not in your plan" : !["primary", "accessory"].includes(c.role) ? "not a role" : f.slot.role === c.role ? "already is" : ""; }
    else if (c.op === "move") { const to = +c.position; text = `${at}: move ${f ? name(f.slot.exercise) : c.slot} to spot ${to}`; problem = !f ? "that lift is not in your plan" : !(Number.isInteger(to) && to >= 1 && to <= f.s.slots.length) ? "not a spot in that day" : to === f.i + 1 ? "already there" : ""; }
    else if (c.op === "rest_time") { const nm = (REST_MODES.find((x) => x[0] === c.mode) || [])[1]; text = `Set rest between sets to ${nm || "?"}`; problem = !nm ? "not an option" : (S.me.settings.rest || "standard") === c.mode ? "already set" : ""; }
    else if (c.op === "no_go") { text = `Add ${name(c.exercise)} to your no-go list`; problem = !known.has(c.exercise) ? "not a lift in the library" : isNoGo(c.exercise) ? "already on it" : ""; }
    else { text = "A change the app does not know how to make"; problem = "skipped"; }
    out.push({ ok: !problem, text, problem, why, c });
  }
  return out;
}
/** Apply the changes that passed the check. Returns how many were made. History is never touched. */
export function applyPlanChanges(b, changes) {
  let n = 0;
  for (const c of (Array.isArray(changes) ? changes : []).slice(0, 12)) {
    const line = describeChanges(b, [c])[0]; if (!line || !line.ok) continue;   // re-checked one at a time: an earlier change can rule out a later one
    const f = c.slot ? findSlot(b, String(c.slot)) : null;
    if (c.op === "swap") { f.slot.exercise = c.to; delete f.slot.display_name; delete f.slot.alternates; applyLoad(f.slot, c.to); }
    else if (c.op === "remove") f.s.slots.splice(f.i, 1);
    else if (c.op === "add") {
      const s = b.plan.sessions.find((x) => x.key === c.session), secs = ex(c.exercise).measure === "seconds", r = Array.isArray(c.reps) && c.reps.length === 2 ? [+c.reps[0], +c.reps[1]] : secs ? [30, 60] : [8, 12];
      const slot = { key: `${s.key}.x${uid().slice(0, 6)}`, role: "accessory", exercise: c.exercise, reps: Object.fromEntries(b.plan.phases.map((p) => [p.key, r])) };
      if (c.sets) slot.sets = +c.sets;
      applyLoad(slot, c.exercise);
      if (c.seconds) { slot.measure = "seconds"; slot.load = "bodyweight"; delete slot.increment; }
      s.slots.push(slot);
    }
    else if (c.op === "sets") f.slot.sets = +c.sets;
    else if (c.op === "reps") { for (const k of Object.keys(f.slot.reps)) if (Array.isArray(f.slot.reps[k])) f.slot.reps[k] = [+c.reps[0], +c.reps[1]]; }
    else if (c.op === "size") resizeBlock(b, SIZE_OK(b), +c.size);
    else if (c.op === "style") setStyle(b, c.style);
    else if (c.op === "easy_week") startEasyWeek(b, String(c.until), { week: +c.resume_week || Math.min(pos(b).week, b.plan.weeks) });
    else if (c.op === "place") setPlace(b, +c.week, b.plan.rotation.findIndex((e) => e.session === c.session));
    else if (c.op === "add_day") {
      const ri = restFor(b, c.weekday), key = "day_" + uid().slice(0, 6), wd = b.plan.rotation[ri].suggested_weekday;
      b.plan.sessions.push({ key, title: String(c.title || "New day").trim().slice(0, 40) || "New day", subtitle: String(c.note || "").trim().slice(0, 80) || "Added with Coach", slots: c.exercises.slice(0, 10).map((l, i) => coachSlot(b, key, l, i)) });
      b.plan.rotation[ri] = Object.assign({ session: key }, wd ? { suggested_weekday: wd } : {});
      b.plan.days_per_week = b.plan.rotation.filter((e) => e.session).length;
    }
    else if (c.op === "remove_day") {
      const ri = b.plan.rotation.findIndex((e) => e.session === c.session), wd = ri >= 0 ? b.plan.rotation[ri].suggested_weekday : null;
      if (ri >= 0) b.plan.rotation[ri] = Object.assign({ rest: true, suggest: ["walking", "mobility"] }, wd ? { suggested_weekday: wd } : {});
      b.plan.sessions = b.plan.sessions.filter((x) => x.key !== c.session);
      b.plan.days_per_week = b.plan.rotation.filter((e) => e.session).length;
    }
    else if (c.op === "rename_day") b.plan.sessions.find((x) => x.key === c.session).title = String(c.title).trim().slice(0, 40);
    else if (c.op === "role") f.slot.role = c.role;
    else if (c.op === "move") { const [sl] = f.s.slots.splice(f.i, 1); f.s.slots.splice(+c.position - 1, 0, sl); }
    else if (c.op === "rest_time") { S.me.settings.rest = c.mode; touchMe(); }
    else if (c.op === "no_go") { S.me.no_go.push({ exercise_id: c.exercise, reason: String(c.reason || "pain").slice(0, 40), since: ymd() }); touchMe(); }
    n++;
  }
  if (n) touch(b);
  return n;
}
ACT.edSaveAs = () => sheet("Save as my own plan", `<p class="small muted">It shows under Find a plan as yours. You can start it again later, or share it with a group.</p>${field("pname", "Name", edBlock().title + " (mine)")}
  <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="edSaveDo">Save</button></div>`);
ACT.edSaveDo = () => { const p = saveAsProgram(edBlock(), val("pname")); closeSheet(); toast(`Saved as ${p.title}`); };
export function saveAsProgram(b, title) {
  const tpl = JSON.parse(JSON.stringify(b.plan));
  delete tpl.size; tpl.sessions.forEach((s) => s.slots.forEach((x) => delete x.tier));   // a plan you saved is exactly what you built: one size
  tpl.title = title || b.title; tpl.slug = "my-" + uid().slice(0, 8); tpl.author = S.me.display_name || "Me";
  const p = touch({ id: uid(), slug: tpl.slug, version: 1, title: tpl.title, focus: tpl.focus, weeks: tpl.weeks, days_per_week: tpl.days_per_week, template: tpl });
  S.programs.push(p); save();
  return p;
}
