// The iPhone Home Screen app: every page is as tall as the screen (or iOS leaves a gap at the bottom, WebKit bug 301108),
// and the page holds still behind the full-screen body. Chromium stands in: it can be told the clock's inset and the
// short height iOS starts with, but it does not have the bug itself. That part needs a real phone.
import { chromium, serveApp, act, see, onboard, setState, check, count, fs, APP } from "./lib.mjs";
const browser = await chromium.launch(), app = await serveApp();
let bad = 0; const ck = (c, l, d) => { try { check(c, l, d); } catch (e) { bad++; console.log(e.message); } };
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DUO = [466, 678];
async function open(name, w, h, screen, insetTop, { standalone = true, insetRight = 0 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.addInitScript(([sw, sh, st]) => {
    for (const [k, v] of [["width", sw], ["height", sh]]) Object.defineProperty(Screen.prototype, k, { get: () => v, configurable: true });
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => st, configurable: true });
  }, [...screen, standalone]);
  const p = await ctx.newPage(); p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message));
  const cdp = await ctx.newCDPSession(p);
  p.inset = (top, right = 0) => cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, right, bottom: 0, left: 0 } });
  await p.inset(insetTop, insetRight); await p.goto(APP); return p;
}
const read = (p) => p.evaluate(() => { const d = document.documentElement, n = document.querySelector(".nav"); return { full: getComputedStyle(d).getPropertyValue("--full").trim(), html: Math.round(d.getBoundingClientRect().height), body: Math.round(document.body.getBoundingClientRect().height), sh: d.scrollHeight, ih: innerHeight, content: Math.round((document.querySelector(".tp-wrap")?.getBoundingClientRect().bottom || 0) + scrollY), nav: n ? Math.round(innerHeight - n.getBoundingClientRect().bottom) : null, wide: d.scrollWidth - innerWidth }; });
const PAGES = ["progress", "friends", "trends", "ask", "body"];
try {
  for (const [name, w, h, screen, inset] of [["open sideways", 951, 669, DUO, 82], ["open upright", 669, 951, DUO, 82], ["iPhone", 393, 852, [393, 852], 59]]) {
    const p = await open(name, w, h, screen, inset); await onboard(p, "Kevin", { plan: "block-2-hypertrophy-strength-lean" }); await p.waitForTimeout(300);
    for (const page of PAGES) {
      // iOS's short height first, then the real one it goes to once the page is tall enough.
      await p.setViewportSize({ width: w, height: h - inset }); await p.goto(APP + "#" + page); await p.reload(); await p.waitForTimeout(500);
      const a = await read(p); ck(a.full === h + "px" && a.html >= h && a.body >= h, `${name}, ${page}: the page is as tall as the screen`, JSON.stringify(a));
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(1100);
      const b = await read(p); ck(b.full === h + "px" && b.ih === h && b.sh === Math.max(h, b.content) && b.wide <= 0, `${name}, ${page}: at full height it adds no empty scroll`, JSON.stringify([a, b]));
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name.replace(/ /g, "-")}-${page}.png` });
    }
    // The full-screen body: opened part way down the page, closed again.
    await p.goto(APP + "#body"); await p.locator("canvas.bcanvas").waitFor({ timeout: 20000 }); await p.waitForTimeout(400);
    await p.evaluate(() => scrollTo(0, 120)); await p.waitForTimeout(100); const y0 = await p.evaluate(() => scrollY);
    await p.evaluate(() => document.querySelector('[data-act="bodyBig"]').click()); await p.waitForTimeout(300);
    const at = () => p.evaluate(() => { const r = document.getElementById("bodystage").getBoundingClientRect(); return { t: r.top, l: r.left, w: r.width, h: r.height, iw: innerWidth, ih: innerHeight, y: scrollY, pos: getComputedStyle(document.body).position, html: document.documentElement.getBoundingClientRect().height, sh: document.documentElement.scrollHeight }; });
    const g = await at(); ck(y0 > 50 && g.t === 0 && g.l === 0 && g.w === g.iw && g.h === g.ih && g.pos === "fixed" && g.html >= h, `${name}: the full-screen body covers the screen, with the page pinned`, JSON.stringify([y0, g]));
    ck(await p.evaluate(() => getComputedStyle(document.body, "::after").display === "none"), `${name}: and it runs under the clock, with no bar across it`);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name.replace(/ /g, "-")}-fullbody.png` });
    await p.evaluate(() => scrollTo(0, 400)); await p.mouse.move(w / 2, 20); await p.mouse.wheel(0, 500); await p.waitForTimeout(150);
    const g2 = await at(); ck(g2.y === 0 && g2.t === 0, `${name}: nothing slides when you scroll it`, JSON.stringify(g2));
    await act(p, "bodyLens", '[data-v="recovery"]'); await p.waitForTimeout(100); ck((await at()).pos === "fixed", `${name}: a redraw keeps it pinned`);
    await act(p, "bodyBig"); await p.waitForTimeout(300);
    const e = await p.evaluate(() => ({ y: scrollY, held: document.body.classList.contains("held"), top: document.body.style.top }));
    ck(e.y === y0 && !e.held && !e.top, `${name}: closing it puts you back where you were`, JSON.stringify([y0, e]));
    // Leaving from full screen lets the page go too.
    await act(p, "bodyBig"); await p.evaluate(() => { history.pushState(null, "", "#friends"); dispatchEvent(new PopStateEvent("popstate")); }); await p.waitForTimeout(300);
    ck(await p.evaluate(() => !document.body.classList.contains("held") && !document.getElementById("bodystage")), `${name}: going back from full screen frees the page`);
    ck(!p.errors.length, `${name}: no page errors`, p.errors.join(" | ")); await p.context().close();
  }
  // When it must stay out of the way.
  const full = async (p) => (await read(p)).full;
  for (const [l, a] of [["a Safari tab", ["", 393, 793, [393, 852], 59, { standalone: false }]], ["no bar across the top", ["", 466, 678, DUO, 0, { insetRight: 84 }]], ["a height far from the screen's (keyboard, mid-turn)", ["", 393, 500, [393, 852], 59]], ["a Duo width it doesn't know", ["", 700, 900, DUO, 82]]]) { const p = await open(...a); ck((await full(p)) === "0px", `${l}: leaves the height alone`, await full(p)); await p.context().close(); }
  // Every size in the list, and a fold and a turn while it is open.
  const p = await open("", 466, 678 - 40, DUO, 40), sizes = [[466, 678], [469, 669], [669, 951], [951, 669], [678, 466], [594, 466]], got = [];
  for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h - 40 }); await p.waitForTimeout(80); got.push(await full(p)); }
  ck(got.join() === sizes.map((s) => s[1] + "px").join(), "the Duo's height follows it as it folds and turns", got.join());
  const q = await open("", 852, 393 - 24, [393, 852], 24); ck((await full(q)) === "393px", "another iPhone on its side uses the screen's width", await full(q));
  await q.setViewportSize({ width: 852, height: 600 }); await q.evaluate(() => { document.documentElement.style.setProperty("--full", "1px"); dispatchEvent(new Event("orientationchange")); }); ck((await full(q)) === "0px", "and it is worked out again when the phone turns");
} catch (e) { bad++; console.log("NOT OK - " + (e.stack || e.message)); } finally { await browser.close(); app.close(); }
console.log(`passed: ${count()}  failed: ${bad}`); process.exit(bad ? 1 : 0);
