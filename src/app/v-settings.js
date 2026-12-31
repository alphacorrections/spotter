// Settings, the account sign-in, and the first-run setup.
import { chime } from "./sound.js";
import { S, save, saveNow, touchMe, replaceState, exportData, ex, templates, ago , activeBlock } from "./store.js";
import { ACT, CHG, VIEWS, go, render, backTop, sect, row, note, icon, esc, pill, sheet, closeSheet, toast, chips, field, val, TG , face } from "./ui.js";
import { CLOUD } from "./cloud.js";
import { CONFIG } from "./config.js";
import { SYNC, syncNow, missing, stuck, settleMissing } from "./sync.js";
import { startBlock , REST_MODES, restScale } from "./train.js";
import { FOCUS, EQUIPMENT } from "./words.js";
import { recommended } from "./v-plans.js";
import { openPicker , fmtRest } from "./v-log.js";
import { resetFriends } from "./v-friends.js";

const ALL_GEAR = EQUIPMENT.map(([k]) => k);

/** What the sync could not settle by itself. */
function troubles() {
  const n = missing(), bad = stuck();
  return (n ? `<div class="glass pad mt"><b>Your account is missing ${n} things this phone has</b><p class="small muted">If you deleted them on another device, remove them here too. If you didn't, put them back.</p><div class="flex mt"><button class="tp-btn tp-ghost" data-act="goneDrop">Remove here too</button><button class="tp-btn" data-act="goneBack">Put them back</button></div></div>` : "")
    + (bad.length ? `<p class="small warnt mt">${bad.length} other change${bad.length === 1 ? "" : "s"} could not sync. ${bad.length === 1 ? "It is" : "They are"} safe on this phone. ${esc(bad[0]._err)}</p>` : "");
}
ACT.goneBack = async () => { toast("Putting them back…"); await settleMissing(true); render(); toast(S.sync.error || "Back in your account"); };
ACT.goneDrop = async () => { await settleMissing(false); render(); toast("Removed from this phone"); };

VIEWS.prefs = (params) => {
  if (params && PAGES[params.p]) return settingsPage(params.p);
  const me = S.me;
  let h = backTop("Settings", "Spotter " + CONFIG.version, "goToday");
  h += sect("Account");
  if (!CLOUD.ready()) h += `<div class="glass"><div class="empty">Accounts are not switched on in this build. Your data is saved on this phone only.</div></div>`;
  else if (CLOUD.on()) {
    h += `<div class="glass">` + row({ tile: icon("cloud"), title: CLOUD.email(), sub: S.sync.error ? `Sync problem: ${S.sync.error}` : S.sync.at ? `Synced ${new Date(S.sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Not synced yet", right: S.sync.error ? pill("Check", "warn") : pill("On", "ok") }) +
      `</div>` + ((n) => (n ? `<p class="small warnt mt">${n} session${n === 1 ? "" : "s"} could not sync. ${n === 1 ? "It is" : "They are"} safe on this phone. ${esc(S.activities.find((a) => a._err)._err)}</p>` : ""))(S.activities.filter((a) => a._err).length) + troubles() + `<div class="flex mt"><button class="tp-btn tp-ghost tp-sm" data-act="syncTap">Sync now</button><button class="tp-btn tp-ghost tp-sm" data-act="signOutAsk">Sign out</button></div>`;
  } else {
    h += `<div class="glass">` + row({ tile: icon("cloud"), title: "Sign in with email", sub: CLOUD.lost ? "You were signed out. Sign in again to keep syncing." : "Back up your training and join groups. A code by email, no password.", act: "signIn" }) + `</div>`;
  }
  const gear = me.equipment.length, r = (o) => row(o);
  h += sect("You") + `<div class="glass">` +
    r({ tile: icon("pencil"), title: "Profile", sub: `${me.display_name || "No name yet"} · ${me.units === "kg" ? "kilos" : "pounds"}`, act: "setPage", data: { p: "profile" } }) + `</div>`;
  h += sect("Training") + `<div class="glass">` +
    r({ tile: icon("dumbbell"), title: "Gym and schedule", sub: `${gear ? gear + " kinds of equipment" : "All equipment"} · ${me.days_per_week ? me.days_per_week + " days a week" : "days not set"}`, act: "setPage", data: { p: "gym" } }) +
    r({ tile: icon("timer"), title: "Rest between sets", sub: `${{ short: "Short", long: "Long" }[me.settings.rest] || "Standard"}${Object.keys(me.settings.restLift || {}).length ? ` · ${Object.keys(me.settings.restLift).length} lift${Object.keys(me.settings.restLift).length === 1 ? "" : "s"} set by hand` : ""}`, act: "setPage", data: { p: "rest" } }) +
    r({ tile: icon("close"), title: "No-go list", sub: me.no_go.length ? `${me.no_go.length} lift${me.no_go.length === 1 ? "" : "s"} kept out of your plans` : "Lifts to keep out of your training", act: "setPage", data: { p: "nogo" } }) + `</div>`;
  h += sect("Connections") + `<div class="glass">` +
    r({ tile: icon("moon"), title: "Wearables", sub: "Link Oura for sleep and recovery", act: "goWear" }) +
    r({ tile: icon("doc"), title: "Almanac", sub: "Show your workouts and sleep in your planner", act: "goAlmanac" }) +
    r({ tile: icon("bell"), title: "Notifications", sub: "Off until you turn them on. You pick what and when", act: "goNotify" }) + `</div>`;
  h += sect("App") + `<div class="glass">` +
    r({ tile: icon("palette"), title: "Look", sub: "Dark or light, and color", act: "setPage", data: { p: "look" } }) +
    r({ tile: icon("home"), title: "Add to Home Screen", sub: "Opens like an app, works with no signal", act: "installHelp" }) +
    r({ tile: icon("spark"), title: "Check for an update", sub: "Version " + CONFIG.version, act: "updateTap" }) + `</div>`;
  h += sect("Your data") + `<div class="glass">` +
    r({ tile: icon("doc"), title: "Download my data", sub: "Everything on this phone, as one file", act: "exportTap" }) +
    r({ tile: icon("trash"), title: "Erase this phone's copy", sub: CLOUD.on() ? "Your account keeps everything that has synced" : "Not signed in: this deletes your data for good", act: "eraseAsk" }) + `</div>`;
  return h;
};
// One topic per page, so Settings itself stays a short menu.
const PAGES = {
  profile: ["Profile", "Your name, units and weight jumps"], gym: ["Gym and schedule", "What you train with, and how often"],
  nogo: ["No-go list", "Lifts kept out of your plans"], rest: ["Rest between sets", "How long the timer runs"], look: ["Look", "Dark or light, and color"],
};
function settingsPage(pg) {
  const me = S.me, mode = TG.look.get().mode || "dark";
  let h = backTop(PAGES[pg][0], PAGES[pg][1], "goSettings");
  if (pg === "profile") {
  h += `<div class="glass pad"><div class="photorow">${face(me.display_name, me.avatar, CLOUD.uid() || me.display_name, "lg")}<div><b>Profile picture</b><span class="small muted">Shown to people in your groups. No picture shows your initials.</span>
      <div class="flex mt"><label class="tp-btn tp-sm" for="setphoto">${me.avatar ? "Change photo" : "Add a photo"}</label>${me.avatar ? `<button class="tp-btn tp-ghost tp-sm" data-act="photoDrop">Remove</button>` : ""}</div>
      <input type="file" id="setphoto" accept="image/*" data-chg="setPhoto" hidden></div></div></div>
    <div class="glass pad">${field("setname", "Name your friends see", me.display_name, "First name")}
    <label class="tp-label">Units</label><div class="seg">${[["lb", "Pounds"], ["kg", "Kilos"]].map(([v, l]) => `<button type="button" data-act="setUnits" data-v="${v}" class="${me.units === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <label class="tp-label">Usual weight jump (${me.units})</label><div class="fgrid">${field("setup", "Upper body", me.increments.upper, "", "text", "decimal")}${field("setlow", "Lower body", me.increments.lower, "", "text", "decimal")}</div>
    <button class="tp-btn tp-sm mt" data-act="setSave">Save</button></div>`;
  } else if (pg === "gym") {
  h += `<div class="glass pad"><p class="small muted">Used to mark plans that fit and to filter swaps. Leave it empty if you have everything.</p>${chips("setGear", EQUIPMENT, me.equipment, true)}
    <label class="tp-label">Training days a week</label>${chips("setDays", [2, 3, 4, 5, 6, 7].map((n) => [String(n), String(n)]), String(me.days_per_week || ""))}</div>`;
  } else if (pg === "rest") {
    const mode = me.settings.rest || "standard", b = activeBlock(), roles = (b && b.plan.roles) || { primary: { rest_s: 150 }, accessory: { rest_s: 75 } };
    const main = roles.primary?.rest_s || 150, acc = roles.accessory?.rest_s || 75, own = Object.entries(me.settings.restLift || {});
    h += `<div class="glass pad"><div class="seg">${REST_MODES.map(([v, l]) => `<button type="button" data-act="setRest" data-v="${v}" class="${mode === v ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="flex mt" style="align-items:center;justify-content:space-between"><div><b>Sound when rest ends</b><div class="small muted">A short chime. It plays over your music.</div></div>
        <div class="seg" style="flex:none"><button type="button" data-act="setRestSound" data-v="on" class="${me.settings.restSound !== "off" ? "on" : ""}">On</button><button type="button" data-act="setRestSound" data-v="off" class="${me.settings.restSound === "off" ? "on" : ""}">Off</button></div></div>
      <button type="button" class="tp-btn tp-ghost tp-sm mt" data-act="restSoundTry">Hear it</button>
      <table class="resttab mt"><tr><th></th><th>Main lifts</th><th>Accessories</th></tr>${REST_MODES.map(([v, l]) => `<tr class="${mode === v ? "on" : ""}"><td>${l}</td><td>${fmtRest(restScale(main, v))}</td><td>${fmtRest(restScale(acc, v))}</td></tr>`).join("")}</table>
      <p class="small muted mt">Times for ${b ? esc(b.title) : "most plans"}. Past about 90 seconds, longer rest adds little for accessories. Main lifts gain from 2 to 3 minutes, since you get more reps on the next set. The timer is a guide: it buzzes and never stops you logging.</p></div>`
      + (own.length ? sect("Set by hand") + `<div class="glass">` + own.map(([id, s]) => row({ tile: icon("timer"), title: ex(id).name, sub: fmtRest(s) + " rest", act: "restLiftDrop", data: { id }, chev: false, right: `<span class="small muted">Reset</span>` })).join("") + `</div>` : `<p class="small muted">Tap −30 or +30 on the timer during a set to change one lift. It's remembered here.</p>`);
  } else if (pg === "nogo") {
  h += `<div class="acts" style="margin-bottom:12px"><button class="tp-btn tp-sm" data-act="noGoAdd">+ Add a lift</button></div>` + (me.no_go.length ? `<div class="glass">` + me.no_go.map((n, i) => row({ tile: icon("close"), title: ex(n.exercise_id).name, sub: `${n.reason === "pain" ? "Swapped for pain" : "Avoid"} · since ${n.since || "a while ago"}`, act: "noGoDrop", data: { i }, chev: false, right: `<span class="tp-pill tp-plain">Allow again</span>` })).join("") + `</div>`
    : `<div class="glass"><div class="empty">Lifts to keep out of your training. Add one here, or swap a lift mid-session and pick It hurts.</div></div>`);
  } else {
  h += `<div class="glass pad"><div class="seg">${[["dark", "Dark"], ["light", "Light"], ["auto", "Match phone"]].map(([v, l]) => `<button type="button" data-act="setMode" data-v="${v}" class="${mode === v ? "on" : ""}">${l}</button>`).join("")}</div><div class="dotsrow mt"><span class="small">Color</span>${TG.dots()}</div></div>`;
  }
  return h;
}
ACT.setPage = (d) => go("prefs", { p: d.p });
ACT.setRestSound = (d) => { S.me.settings.restSound = d.v === "off" ? "off" : "on"; touchMe(); render(); if (d.v !== "off") chime(); };
ACT.restSoundTry = () => { if (!chime()) toast("No sound came out. Check the volume and the silent switch."); };
ACT.setRest = (d) => { S.me.settings.rest = d.v; touchMe(); render(); };
ACT.restLiftDrop = (d) => { delete (S.me.settings.restLift || {})[d.id]; touchMe(); render(); toast("Back to the plan's rest for that lift"); };
ACT.setSave = () => {
  const name = val("setname"), up = parseFloat(val("setup")), low = parseFloat(val("setlow"));
  if (!name) return toast("Enter a name");
  S.me.display_name = name.slice(0, 40);
  if (up > 0) S.me.increments.upper = up;
  if (low > 0) S.me.increments.lower = low;
  touchMe(); toast("Saved");
};
ACT.setUnits = (d) => { if (S.me.units === d.v) return; S.me.units = d.v; S.me.increments = d.v === "kg" ? { upper: 2.5, lower: 5 } : { upper: 5, lower: 10 }; touchMe(); render(); toast(`New sets log in ${d.v}. Past sets stay as you logged them.`); };
ACT.setGear = (d) => { const g = S.me.equipment, i = g.indexOf(d.v); if (i >= 0) g.splice(i, 1); else g.push(d.v); touchMe(); render(); };
ACT.setDays = (d) => { S.me.days_per_week = +d.v; touchMe(); render(); };
ACT.noGoAdd = () => openPicker("Add to your no-go list", "noGoPick");
ACT.noGoPick = (d) => {
  if (!S.me.no_go.some((n) => n.exercise_id === d.id)) S.me.no_go.push({ exercise_id: d.id, reason: "avoid", since: new Date().toISOString().slice(0, 10) });
  touchMe(); closeSheet(); render(); toast(`${ex(d.id).name} will not be suggested. Plans that include it will flag it.`);
};
ACT.noGoDrop = (d) => { S.me.no_go.splice(+d.i, 1); touchMe(); render(); };
ACT.setMode = (d) => { TG.look.set(null, d.v); };
ACT.syncTap = async () => { toast("Syncing…"); const ok = await syncNow(); render(); toast(ok ? "Up to date" : S.sync.error || "Could not sync"); };
ACT.installHelp = () => sheet("Add to Home Screen", `<p class="muted">Spotter is a web app. Adding it to your Home Screen gives it its own icon, full screen, and lets it open with no signal.</p>
  <div class="deep"><b>iPhone (Safari)</b><ol class="steps"><li>Open this page in Safari.</li><li>Tap the Share button, the square with an arrow.</li><li>Scroll down and tap Add to Home Screen.</li><li>Open Spotter from the new icon and sign in there. The icon keeps its own sign-in, separate from Safari.</li></ol></div>
  <div class="deep"><b>Android (Chrome)</b><ol class="steps"><li>Tap the three dots, top right.</li><li>Tap Add to Home screen, or Install app.</li></ol></div><div class="acts"><button class="tp-btn" data-close>Got it</button></div>`);
ACT.exportTap = () => {
  const blob = new Blob([exportData()], { type: "application/json" }), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `spotter-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
ACT.eraseAsk = () => sheet("Erase this phone's copy?", `<p class="muted">${CLOUD.on() ? "Everything that has synced stays in your account and comes back when you sign in." : "You are not signed in, so there is no other copy. This cannot be undone."}</p>
  <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn tp-danger" data-act="eraseDo">Erase</button></div>`);
ACT.eraseDo = (d, el) => {
  if (el.dataset.sure !== "1") { el.dataset.sure = "1"; el.textContent = "Tap again to erase"; return; }
  if (CLOUD.on()) CLOUD.signOut();
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith("spotter.ask")) localStorage.removeItem(k); } } catch (e) { /* nothing to clear */ }
  replaceState({}); resetFriends(); closeSheet(); go("onboard");
};

// ---------------------------------------------------------------- account
// The email a code went to, and when, survive a refresh or the app being closed,
// so a code already in your inbox can still be typed in. Codes last an hour.
const A = { email: "" };
const PEND = "spotter.pending";
function pending() { try { const p = JSON.parse(localStorage.getItem(PEND) || "null"); return p && Date.now() - p.at < 3600000 ? p : null; } catch (e) { return null; } }
function setPending(email) { try { localStorage.setItem(PEND, JSON.stringify({ email, at: Date.now() })); } catch (e) { /* in memory only */ } }
function clearPending() { try { localStorage.removeItem(PEND); } catch (e) { /* nothing to clear */ } }
function codeSheet(email) {
  A.email = email;
  sheet("Check your email", `<p class="muted">We sent a sign-in code to <b>${esc(email)}</b>. It can take a minute. Check spam if it is not there. Use the newest email if you got more than one.</p>
    ${field("sgcode", "Code from the email", "", "12345678", "text", "numeric")}
    <div class="acts"><button class="tp-btn tp-ghost" data-act="signNew">Different email</button><button class="tp-btn" data-act="signVerify">Sign in</button></div>`);
}
ACT.signIn = () => {
  const p = pending();
  sheet("Sign in", `<p class="muted">Enter your email and we send a sign-in code. No password. New here? The same steps make your account.</p>
  ${field("sgemail", "Email", p ? p.email : CLOUD.email(), "you@example.com", "email")}
  <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="signSend">Email me a code</button></div>
  ${p ? `<button class="tp-btn tp-ghost tp-block mt" data-act="signHave">I already have a code</button>` : ""}`);
};
ACT.signHave = () => codeSheet(pending().email);
ACT.signNew = () => { clearPending(); ACT.signIn(); };
ACT.signSend = async (d, el) => {
  const email = val("sgemail").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("That email does not look right");
  el.disabled = true; el.textContent = "Sending…";
  try {
    await CLOUD.sendCode(email);
    setPending(email);
    codeSheet(email);
  } catch (e) {
    el.disabled = false; el.textContent = "Email me a code";
    // One code a minute: if one already went to this address, let them type it in.
    if (e.status === 429 && pending()?.email === email) { toast("A code was just sent. Enter it here."); return codeSheet(email); }
    toast(e.status === 429 ? "A code was sent less than a minute ago. Wait a minute, then try again." : e.message);
  }
};
ACT.signVerify = async (d, el) => {
  const code = val("sgcode").replace(/\D/g, "");
  if (code.length < 6 || code.length > 10) return toast("Enter the whole code from the email");
  el.disabled = true; el.textContent = "Checking…";
  try {
    await CLOUD.verify(A.email, code);
    clearPending();
    if (S.owner && S.owner !== CLOUD.uid()) return switchAsk();
    await afterSignIn();
  } catch (e) { el.disabled = false; el.textContent = "Sign in"; toast(/expired|invalid/i.test(e.message) ? "That code is wrong or has expired" : e.message); }
};
async function afterSignIn() {
  const wasNew = !S.me.settings.onboarded;
  await syncNow();
  resetFriends(); closeSheet();
  if (!S.me.settings.onboarded) go("onboard"); else if (wasNew) go("today"); else render();
  toast(S.sync.error ? "Signed in, but the first sync failed. It will retry." : "Signed in. Your training is backed up.");
}
// Two accounts, one phone. The first account's data is set aside, never merged and never deleted.
const STASH = "spotter.v1.stash.";
const unsentCount = () => (S.me._d ? 1 : 0) + S.dels.length + [S.exercises, S.programs, S.blocks, S.changes, S.body, S.health, S.nutrition, S.saved, S.activities].reduce((n, t) => n + t.filter((r) => r._d && !r.open).length, 0);
function switchAsk() {
  const old = S.owner_email || "another account", n = unsentCount();
  sheet("A different account", `<p class="muted">This phone holds training for <b>${esc(old)}</b>. You just signed in as <b>${esc(CLOUD.email())}</b>.</p>
    <p class="muted">Switching sets the first account's data aside and opens this one on its own. Nothing is deleted or mixed. It comes back when ${esc(old)} signs in on this phone again.</p>
    ${n ? `<p class="muted"><b>${n} change${n === 1 ? " has" : "s have"} not synced yet.</b> ${n === 1 ? "It is" : "They are"} kept on this phone, but will only reach that account once ${esc(old)} signs in here again.</p>` : ""}
    <div class="acts"><button class="tp-btn tp-ghost" data-act="switchNo">Go back</button><button class="tp-btn" data-act="switchYes">Switch accounts</button></div>`);
}
ACT.switchNo = () => { CLOUD.signOut(); closeSheet(); render(); toast("Signed out. Nothing changed on this phone."); };
ACT.switchYes = async () => {
  saveNow();
  try { localStorage.setItem(STASH + S.owner, JSON.stringify(S)); } catch (e) { return toast("This phone is out of storage, so the switch was stopped. Nothing changed."); }
  let next = {};
  try { next = JSON.parse(localStorage.getItem(STASH + CLOUD.uid()) || "{}"); } catch (e) { next = {}; }
  replaceState(next);
  S.owner = CLOUD.uid(); S.owner_email = CLOUD.email(); saveNow();
  try { localStorage.removeItem(STASH + CLOUD.uid()); } catch (e) { /* fine */ }
  await afterSignIn();
};
ACT.signOutAsk = () => {
  const unsent = S.me._d || S.activities.some((a) => a._d && !a.open) || S.blocks.some((b) => b._d);
  sheet("Sign out?", `<p class="muted">${unsent ? "Some changes have not reached your account yet. Tap Sync now first, or they stay only on this phone." : "Everything is backed up. Your data stays on this phone until you erase it, and syncs again when you sign back in. If someone else signs in here, your data is set aside for you, not mixed with theirs."}</p>
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Stay signed in</button><button class="tp-btn tp-danger" data-act="signOutDo">Sign out</button></div>`);
};
ACT.signOutDo = () => { CLOUD.signOut(); resetFriends(); closeSheet(); render(); toast("Signed out"); };

// ---------------------------------------------------------------- first run
const O = { step: 0 };
const dots = () => `<div class="sxhead">${O.step ? `<button class="ibtn" data-act="obBack" aria-label="Back">${icon("back")}</button>` : ""}<div class="stepdots">${[0, 1, 2, 3].map((i) => `<i class="${i <= O.step ? "on" : ""}"></i>`).join("")}</div></div>`;
VIEWS.onboard = () => {
  const me = S.me;
  // Account first: your training is backed up from the first set, and groups work straight away.
  if (CLOUD.ready() && !CLOUD.on() && !O.noAccount) return `<span class="eyebrow hi">Spotter</span><h1 class="flowh">Know what to lift today, and beat it next time</h1>
    <p class="flowp muted">Start with your email. It creates your account, backs up every session, and lets you join your friends' group.</p>
    <div class="glass pad"><p class="small muted">No password. You get a code by email and type it in. New here or coming back, it is the same step.</p>
    <button class="tp-btn big1 tp-block mt" data-act="signIn">Continue with email</button></div>
    <button class="tp-btn tp-ghost tp-block mt" data-act="obNoAccount">Not now, set up without an account</button>
    <p class="small muted mt" style="text-align:center">Without an account your training lives only on this phone.</p>`;
  if (O.step === 0) return dots() + `<span class="eyebrow hi">Spotter</span><h1 class="flowh">Know what to lift today, and beat it next time</h1>
    <p class="flowp muted">A plan, a target for every set, and a reason behind each one. Four quick questions, then you are in.</p>
    ${field("obname", "Your first name", me.display_name, "What your friends will see")}
    <label class="tp-label">Units</label><div class="seg" id="obunits">${[["lb", "Pounds"], ["kg", "Kilos"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${me.units === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <button class="tp-btn big1 tp-block mt" data-act="obNext">Next</button>
    ${CLOUD.ready() && !CLOUD.on() ? `<button class="tp-btn tp-ghost tp-block mt" data-act="signIn">Sign in with email instead</button>` : ""}`;
  if (O.step === 1) return dots() + `<h1 class="flowh">What are you training for?</h1><p class="flowp muted">This picks your plan. You can change it any time.</p>` +
    Object.entries(FOCUS).map(([k, f]) => `<button class="tp-opt${me.settings.focus === k ? " tp-on" : ""}" data-act="obFocus" data-v="${k}"><span><b>${esc(f.name)}</b><span>${esc(f.line)}. ${esc(f.how.split(". ")[0])}.</span></span></button>`).join("");
  if (O.step === 2) return dots() + `<h1 class="flowh">How many days a week?</h1><p class="flowp muted">Be honest. A plan you finish beats a bigger one you skip.</p>
    ${chips("obDays", [2, 3, 4, 5, 6, 7].map((n) => [String(n), `${n} days`]), String(me.days_per_week || ""))}
    ${me.days_per_week === 7 ? `<p class="small muted mt">Lifting plans top out at 6 days, so your muscles get a day to recover. Day 7 becomes your cardio, yoga or mobility day.</p>` : ""}
    <h2 class="flowh2">What do you have to train with?</h2>
    <div class="chips"><button class="chip${me.equipment.length === ALL_GEAR.length ? " on" : ""}" data-act="obGym">Full gym</button><button class="chip${me.equipment.length === 2 && me.equipment.includes("dumbbell") ? " on" : ""}" data-act="obHome">Dumbbells at home</button><button class="chip${me.settings.gear === "none" ? " on" : ""}" data-act="obNone">No equipment</button></div>
    <p class="small muted mt">You can fine-tune the list in Settings.</p>
    <button class="tp-btn big1 tp-block mt" data-act="obNext"${me.days_per_week ? "" : " disabled"}>Next</button>`;
  const t = recommended();
  return dots() + `<span class="eyebrow hi">Your plan</span><h1 class="flowh">${esc(t.title)}</h1>
    <p class="flowp muted">${esc(t.summary)}</p>
    <div class="glass pad"><div class="kv"><span>Goal</span><b>${esc(FOCUS[t.focus].name)}</b></div><div class="kv"><span>Schedule</span><b>${t.days_per_week} days a week, ${t.weeks} weeks</b></div><div class="kv"><span>First session</span><b>${esc(t.sessions[0].title)}</b></div></div>
    ${note(`<b>Your first week sets your starting weights.</b> Pick loads that feel moderate. From week two the app gives you a target for every set.`)}
    <button class="tp-btn big1 tp-block mt" data-act="obStart" data-slug="${t.slug}">Start this plan</button>
    <button class="tp-btn tp-ghost tp-block mt" data-act="obBrowse">See all ${templates.length} plans</button>
    <button class="tp-btn tp-ghost tp-block mt" data-act="obSkip">Skip, I will just log workouts</button>`;
};
ACT.obBack = () => { O.step = Math.max(0, O.step - 1); render(); };
ACT.obNext = () => {
  if (O.step === 0) {
    const name = val("obname");
    if (!name) return toast("Enter your first name");
    S.me.display_name = name.slice(0, 40);
    const u = document.querySelector("#obunits .on").getAttribute("data-v");
    if (u !== S.me.units) { S.me.units = u; S.me.increments = u === "kg" ? { upper: 2.5, lower: 5 } : { upper: 5, lower: 10 }; }
  }
  O.step += 1; touchMe(); render(); scrollTo(0, 0);
};
ACT.obFocus = (d) => { S.me.settings.focus = d.v; O.step = 2; touchMe(); render(); scrollTo(0, 0); };
ACT.obDays = (d) => { S.me.days_per_week = +d.v; touchMe(); render(); };
ACT.obGym = () => { S.me.equipment = ALL_GEAR.slice(); delete S.me.settings.gear; touchMe(); render(); };
ACT.obHome = () => { S.me.equipment = ["dumbbell", "bench"]; delete S.me.settings.gear; touchMe(); render(); };
ACT.obNone = () => { S.me.equipment = []; S.me.settings.gear = "none"; touchMe(); render(); };
function finishOnboard() { S.me.settings.onboarded = true; O.step = 0; touchMe(); saveNow(); syncNow(); }   // push the new profile now, not on the next change
ACT.obNoAccount = () => { O.noAccount = true; render(); };
ACT.obStart = (d) => { startBlock(templates.find((t) => t.slug === d.slug)); finishOnboard(); go("today"); };
ACT.obBrowse = () => { finishOnboard(); go("plans"); };
ACT.obSkip = () => { finishOnboard(); go("today"); };
export { SYNC, CHG, save, ago };

// Profile picture: pick a photo, then drag and zoom it inside the circle. Saved as a 192 px square.
const CROP = { img: null, box: 260, z: 1, x: 0, y: 0, base: 1, url: null };
function cropClamp() {
  const k = CROP.base * CROP.z, w = CROP.img.naturalWidth * k, h = CROP.img.naturalHeight * k;
  CROP.x = Math.min(0, Math.max(CROP.box - w, CROP.x)); CROP.y = Math.min(0, Math.max(CROP.box - h, CROP.y));
}
function cropDraw() {
  const el = document.getElementById("cropimg"); if (!el) return;
  cropClamp(); const k = CROP.base * CROP.z;
  el.style.width = CROP.img.naturalWidth * k + "px"; el.style.height = CROP.img.naturalHeight * k + "px"; el.style.transform = `translate(${CROP.x}px, ${CROP.y}px)`;
}
function cropZoom(z) {   // zoom about the middle of the circle
  const c = CROP.box / 2, k0 = CROP.base * CROP.z, px = (c - CROP.x) / k0, py = (c - CROP.y) / k0;
  CROP.z = Math.min(4, Math.max(1, z)); const k = CROP.base * CROP.z; CROP.x = c - px * k; CROP.y = c - py * k; cropDraw();
}
function cropOpen(img) {
  const stage0 = Math.min(260, Math.max(180, innerWidth - 96));
  Object.assign(CROP, { img, box: stage0, z: 1, base: stage0 / Math.min(img.naturalWidth, img.naturalHeight) });
  CROP.x = (stage0 - img.naturalWidth * CROP.base) / 2; CROP.y = (stage0 - img.naturalHeight * CROP.base) / 2;
  sheet("Fit your photo", `<p class="small muted">Drag to move it. Use the slider to zoom. What is inside the circle is what your group sees.</p>
    <div class="cropstage" id="cropstage" style="width:${stage0}px;height:${stage0}px"><img id="cropimg" alt="" draggable="false"><span class="cropring"></span></div>
    <label class="tp-label" for="cropzoom">Zoom</label><input type="range" id="cropzoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom">
    <div class="acts"><button class="tp-btn tp-ghost" data-close>Cancel</button><button class="tp-btn" data-act="cropSave">Use this photo</button></div>`);
  const el = document.getElementById("cropimg"), stage = document.getElementById("cropstage"), zoom = document.getElementById("cropzoom");
  el.src = img.src; cropDraw();
  const pts = new Map(); let pinch = 0;
  stage.addEventListener("pointerdown", (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
  stage.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 1) { CROP.x += e.clientX - p[0]; CROP.y += e.clientY - p[1]; cropDraw(); }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { cropZoom(CROP.z * (d / pinch)); zoom.value = CROP.z; } pinch = d; }
  });
  const up = (e) => { pts.delete(e.pointerId); pinch = 0; };
  stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
  zoom.addEventListener("input", () => cropZoom(+zoom.value));
}
ACT.cropSave = () => {
  if (!CROP.img) return closeSheet();
  try {
    const k = CROP.base * CROP.z, side = CROP.box / k, c = document.createElement("canvas"); c.width = c.height = 192;
    c.getContext("2d").drawImage(CROP.img, -CROP.x / k, -CROP.y / k, side, side, 0, 0, 192, 192);
    let out = c.toDataURL("image/jpeg", 0.82);
    if (out.length > 60000) out = c.toDataURL("image/jpeg", 0.6);
    if (!/^data:image\/jpeg;base64,/.test(out) || out.length > 80000) throw new Error("size");
    S.me.avatar = out; touchMe(); closeSheet(); render(); toast("Photo saved");
  } catch (e) { toast("That photo could not be saved. Try another one."); }
  if (CROP.url) { URL.revokeObjectURL(CROP.url); CROP.url = null; } CROP.img = null;
};
CHG.setPhoto = (v, d, el) => {
  const f = el.files && el.files[0]; el.value = ""; if (!f) return;
  if (!/^image\//.test(f.type)) return toast("Pick a photo");
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => { if (!img.naturalWidth) return toast("That photo could not be read. Try another one."); CROP.url = url; cropOpen(img); };
  img.onerror = () => { URL.revokeObjectURL(url); toast("That photo could not be read. Try another one."); };
  img.src = url;
};
ACT.photoDrop = () => { S.me.avatar = null; touchMe(); render(); toast("Photo removed"); };
