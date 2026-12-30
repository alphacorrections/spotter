// iPhone Duo check: every screen at the nine sizes Kevin measured on his Duo.
// Takes a picture of each and measures what the layout rules care about.
//   node tests/e2e/duo.mjs <out dir>      -> <out>/<size>/<screen>.png and <out>/report.json
import { chromium, serveApp, phone, act, see, state, onboard, logAll, fs, path, APP } from "./lib.mjs";

const out = path.resolve(process.argv[2] || "/tmp/duo");
export const SIZES = [
  ["app-closed", 466, 678], ["app-closed-382", 382, 678], ["app-closed-side", 678, 466], ["app-closed-side-594", 594, 466],
  ["app-open", 669, 951], ["app-open-side", 951, 669], ["app-split", 469, 669],
  ["tab-closed", 382, 580], ["tab-closed-side", 594, 368], ["tab-open", 669, 867], ["tab-open-side", 951, 585],
];
// DUO_ONLY=body,progress checks just those screens.
const ONLY = process.env.DUO_ONLY ? process.env.DUO_ONLY.split(",") : null;
const SCREENS = ["today", "plans", "progress", "friends", "calendar", "coach", "eat", "prefs", "routines", "notify", "ask", "wear", "saved", "editor", "mobility", "body", "trends", "log"].filter((s) => !ONLY || ONLY.includes(s));
const FOLD = 334;

// What the rules measure, run inside the page.
const measure = (FOLD) => {
  const W = innerWidth, H = innerHeight, vis = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W; };
  const name = (el) => (el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "")) + (el.dataset.act ? `[${el.dataset.act}]` : "");
  const res = { overflow: document.documentElement.scrollWidth - W, onFold: [], small: [], pinned: [], vh: [] };
  // Things that would sit on the fold: controls, and any element that holds its own text, crossing x = FOLD.
  if (W >= 640 && W < 760) {
    for (const el of document.querySelectorAll("body *")) {
      if (!vis(el) || el.closest(".bgfx")) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
      const ctl = /^(BUTTON|INPUT|SELECT|TEXTAREA|A|IMG|CANVAS|SVG)$/i.test(el.tagName) || el.dataset.act;
      if (!own && !ctl) continue;
      const r = el.getBoundingClientRect();
      if (r.left < FOLD - 4 && r.right > FOLD + 4) res.onFold.push(name(el) + " " + Math.round(r.left) + "-" + Math.round(r.right));
    }
  }
  // A finger-sized probe: 22 px each way from the middle must still land on the control (or its label).
  // A finger-sized probe: 22 px each way from the middle of the control (or of the label that holds it).
  // A probe fails only where it falls outside the control's own box and lands on something else, so a card
  // half under the tab bar or a sheet is not counted as small.
  const OVER = "#sheet, .nav, .restchip, .toast, .updbar, .tp-busy";
  for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [data-act], [data-nav]")) {
    if (!vis(el) || (el.parentElement && el.parentElement.closest("button"))) continue;
    const box = (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.closest("label")) || el;
    const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const mine = (h) => h && (h === box || box.contains(h) || h === el || (el.id && document.querySelector(`label[for="${el.id}"]`)?.contains(h)));
    if (!mine(document.elementFromPoint(cx, cy))) continue;          // covered right now
    let why = "";
    const fails = [[-21.5, 0], [21.5, 0], [0, -21.5], [0, 21.5]].some(([dx, dy]) => {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return false;
      const h = document.elementFromPoint(x, y);
      if (h && h.closest(OVER) && !box.closest(OVER)) return false;
      if (!mine(h)) { why = `${dx},${dy}->${h ? name(h) : "none"}`; return true; }
    });
    if (fails) res.small.push(name(el) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " " + why);
  }
  // Tile grids: the last row should not be half empty.
  res.halfRow = [];
  for (const g of document.querySelectorAll(".tp-stats, .coachstats, .fgrid, .pals, .g2, .tiles, .rate, .howimgs")) {
    if (!vis(g)) continue;
    const kids = [...g.children].filter((k) => k.getBoundingClientRect().width > 0), gw = g.getBoundingClientRect().width;
    const tops = [...new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top)))];
    if (tops.length < 2) continue;
    const lastRow = kids.filter((k) => Math.round(k.getBoundingClientRect().top) === tops[tops.length - 1]);
    const used = lastRow.reduce((a, k) => a + k.getBoundingClientRect().width, 0);
    if (used < gw * 0.75) res.halfRow.push(name(g) + " " + lastRow.length + " of " + kids.length);
  }
  for (const el of document.querySelectorAll("body *")) {
    const p = getComputedStyle(el).position;
    if ((p === "fixed" || p === "sticky") && vis(el) && !el.closest(".bgfx") && !el.classList.contains("bgfx")) res.pinned.push(name(el) + " " + p);
  }
  // The folded Duo's clock pill: right 84 px of the top 240, on the full 466-wide screen.
  res.pill = [];
  if (W === 466 && H > W) for (const el of document.querySelectorAll("body *")) {
    if (!vis(el) || el.closest(".bgfx")) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    const ctl = /^(BUTTON|INPUT|SELECT|TEXTAREA|A|IMG|SVG)$/i.test(el.tagName) || el.dataset.act;
    if (!own && !ctl) continue;
    const r = el.getBoundingClientRect();
    if (r.right > W - 84 && r.top < 240 && r.bottom > 0) res.pill.push(name(el) + " " + Math.round(r.left) + "," + Math.round(r.top));
  }
  // Folded, the page itself runs full width (iOS reports an 84 right inset there; the page must not pad by it).
  if (W === 466 && H > W) { const wr = document.querySelector(".tp-wrap"); res.wrapPad = wr ? parseFloat(getComputedStyle(wr).paddingRight) : null; }
  return res;
};

async function seed(browser) {
  const p = await phone(browser, "seed", { width: 382 });
  await onboard(p, "Kevin", { focus: "hypertrophy", days: 5, plan: "block-2-hypertrophy-strength-lean" });
  await see(p, "Up next");
  await act(p, "start"); await see(p, "Walking Lunge DB");
  await logAll(p, (i, n, cur) => (cur ? null : 40 + i * 10), (i, n, cur) => (cur ? null : 10));
  await act(p, "finishAsk"); await act(p, "finishDo"); await p.waitForTimeout(300);
  await p.locator("#sheet [data-close]").first().click().catch(() => {});
  // Back-date that one to two days ago, so today is open, then start the next session with one set in.
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("spotter.v1")), d = 2 * 864e5; s.activities.forEach((a) => { for (const k of ["started_at", "ended_at"]) if (a[k]) a[k] = new Date(Date.parse(a[k]) - d).toISOString(); (a.efforts || []).forEach((e) => { e.logged_at = new Date(Date.parse(e.logged_at) - d).toISOString(); }); }); s.blocks.forEach((b) => { b.last_done = null; }); localStorage.setItem("spotter.v1", JSON.stringify(s)); });
  await p.goto(APP + "#today"); await p.reload(); await p.waitForTimeout(300);
  const ls = await p.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))));
  await p.context().close();
  return ls;
}

async function page(browser, w, h, ls) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: "block", reducedMotion: "reduce", hasTouch: true, isMobile: false, screen: { width: 466, height: 678 } });
  await ctx.addInitScript((ls) => { if (!sessionStorage.getItem("seeded")) { const o = JSON.parse(ls); for (const k in o) localStorage.setItem(k, o[k]); sessionStorage.setItem("seeded", 1); } }, ls);
  const p = await ctx.newPage();
  p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message));
  return p;
}

const browser = await chromium.launch();
const app = await serveApp();
const report = {};
try {
  const ls = await seed(browser);
  for (const [size, w, h] of SIZES) {
    const dir = path.join(out, size); fs.mkdirSync(dir, { recursive: true });
    const p = await page(browser, w, h, ls);
    report[size] = {};
    const snap = async (screen) => { await p.waitForTimeout(200); await p.screenshot({ path: path.join(dir, screen + ".png") }); report[size][screen] = await p.evaluate(measure, FOLD); };
    for (const s of SCREENS) {
      if (s === "log") { await p.goto(APP + "#today"); await p.waitForTimeout(300); await act(p, "start").catch(() => {}); await p.locator("#lift0").waitFor({ timeout: 5000 }).catch(() => {}); }
      else { await p.goto(APP + "#" + s); await p.waitForTimeout(250); }
      if (s === "body") { await p.waitForFunction(() => document.querySelector(".bcanvas") && document.querySelector(".bcanvas").width > 10, null, { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(500); }
      await snap(s);
      if (s === "body") { await act(p, "bodyPick", '[data-k="quads"]').catch(() => {}); await p.waitForTimeout(500); await snap("body-picked"); await act(p, "bodyLayer", '[data-v="shape"]'); await p.waitForTimeout(400); await snap("body-shape"); }
    }
    if (ONLY && !ONLY.includes("log")) { if (p.errors.length) report[size].errors = p.errors; await p.context().close(); console.log("shot", size); continue; }
    // Log screen extras: a set logged (rest timer), a sheet, a toast, the update bar.
    const w0 = p.locator('#lift0 .setrow.next input[data-f="weight"]');
    if (await w0.count() && !(await w0.inputValue())) { await w0.fill("40"); await w0.blur(); }
    await act(p, "logSet").catch(() => {}); await p.waitForTimeout(300); await snap("log-rest");
    await act(p, "how", '[data-i="0"]').catch(() => {}); await p.waitForTimeout(250); await snap("log-sheet");
    await p.evaluate(() => { document.getElementById("sheet")?.remove(); const t = document.createElement("div"); t.className = "toast"; t.textContent = "Set saved. Rest starts now."; document.body.appendChild(t);
      const u = document.createElement("button"); u.className = "updbar"; u.innerHTML = "<b>Update ready</b><span>Tap to load the new version</span>"; document.body.appendChild(u); });
    await snap("log-toast");
    await p.evaluate(() => { document.querySelectorAll(".toast,.updbar").forEach((x) => x.remove()); });
    await p.goto(APP + "#today"); await p.waitForTimeout(250); await snap("today-open");
    // Leave the session open state out of the next size: cancel by reseeding on a fresh context.
    if (p.errors.length) report[size].errors = p.errors;
    await p.context().close();
    console.log("shot", size);
  }
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 1));
} finally { await browser.close(); app.close(); }
