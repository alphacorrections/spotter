// Fold and unfold in the middle of a task (iPhone Duo): the layout changes, nothing you were doing is lost.
import { chromium, serveApp, act, see, onboard, check, count, APP } from "./lib.mjs";
const CLOSED = { width: 466, height: 678 }, OPEN = { width: 669, height: 951 }, SIDE = { width: 951, height: 669 };
const browser = await chromium.launch();
const app = await serveApp();
let bad = 0;
const ck = (c, label, d) => { try { check(c, label, d); } catch (e) { bad++; console.log(e.message); } };
try {
  // The Duo's screen always reads 466 x 678, open or closed; the app gets the full 466 folded.
  const ctx = await browser.newContext({ viewport: CLOSED, screen: { width: 466, height: 678 }, deviceScaleFactor: 1, serviceWorkers: "block", reducedMotion: "reduce" });
  const p = await ctx.newPage(); p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message));
  await p.goto(APP);
  await onboard(p, "Kevin", { plan: "block-2-hypertrophy-strength-lean" });
  await act(p, "start"); await p.locator("#lift2").waitFor();
  const order = () => p.evaluate(() => [...document.querySelectorAll(".tp-wrap .lift")].map((x) => x.id).join(","));
  const before = await order();
  const snapSide = async () => { if (process.env.FOLD_SHOT) { await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150); await p.screenshot({ path: process.env.FOLD_SHOT }); } };
  const fold = async (size) => { await p.setViewportSize(size); await p.waitForTimeout(450); };
  const paned = () => p.evaluate(() => !!document.querySelector(".tp-wrap .panes"));

  const fin = await p.locator('[data-act="finishAsk"]').boundingBox();
  const inHeader = (b) => b.x + b.width <= 466 - 84 && b.y < 120;
  ck(inHeader(fin) && !(await p.evaluate(() => document.querySelector(".duorail"))), "folded, Finish stays up in the header, left of the clock pill", JSON.stringify(fin));
  ck(await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tp-wrap")).paddingRight) === 16), "and the page runs the full width");
  await p.setViewportSize(OPEN); await p.waitForTimeout(450);
  const finOpen = await p.locator('[data-act="finishAsk"]').boundingBox();
  ck(await p.evaluate(() => !document.querySelector(".duorail") && !!document.querySelector('.top [data-act="finishAsk"]')), "open, Finish is back in the header", JSON.stringify(finOpen));
  // Open sideways: Finish sits in the column at the right edge, below the tallest clock pill (it grows when music plays).
  await p.setViewportSize(SIDE); await p.waitForTimeout(1100);
  // Chromium has no right-hand status strip, so stand in for what iOS reports there (an 84-point right inset).
  await p.evaluate(() => { const d = document.documentElement; window._duo = window.duoCheck; window.duoCheck = () => { d.setAttribute("data-duo", ""); d.style.setProperty("--duo-strip", "84px"); return true; }; window.duoCheck(); dispatchEvent(new Event("duochange")); });
  await p.waitForTimeout(200);
  const finSide = await p.locator('.duorail [data-act="finishAsk"]').boundingBox().catch(() => null);
  ck(!!finSide && finSide.y >= 245 && finSide.x >= SIDE.width - 84 && finSide.y + finSide.height < SIDE.height - 20, "open sideways, Finish sits in the right-hand column, clear below the clock pill", JSON.stringify(finSide));
  await p.evaluate(() => scrollTo(0, 600)); await p.waitForTimeout(200);
  const finScrolled = await p.locator('.duorail [data-act="finishAsk"]').boundingBox().catch(() => null);
  ck(!!finScrolled && Math.abs(finScrolled.y - finSide.y) < 1, "and stays put when the page scrolls", JSON.stringify(finScrolled));
  await snapSide();
  await p.evaluate(() => { scrollTo(0, 0); window.duoCheck = window._duo; window.duoCheck(); dispatchEvent(new Event("duochange")); });
  await p.setViewportSize(CLOSED); await p.waitForTimeout(450);
  // Typing a weight when the phone opens: nothing moves under the keyboard.
  const w = p.locator('#lift2 input[data-f="weight"]').first();
  await w.scrollIntoViewIfNeeded(); await w.click(); await w.fill("55");
  await fold(OPEN);
  ck(!(await paned()) && (await p.evaluate(() => document.activeElement && document.activeElement.dataset.f === "weight")), "unfolding while typing a weight does not move the page under you");
  await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(450);
  ck(await paned(), "leaving the field lays the open screen out in two panes");
  ck((await p.locator('#lift2 input[data-f="weight"]').first().inputValue()) === "55", "the weight you typed is still there");
  const r2 = await p.locator("#lift2").boundingBox();
  ck(r2 && r2.y < OPEN.height && r2.y + r2.height > 0, "and the lift you were on is still on screen", JSON.stringify(r2));
  const fold1 = await p.evaluate(() => [...document.querySelectorAll(".pane")].map((x) => Math.round(x.getBoundingClientRect().left) + "-" + Math.round(x.getBoundingClientRect().right)).join(" "));
  ck(/^16-\d+ \d+-653$/.test(fold1) && fold1.split(" ").map((s) => s.split("-")).every(([a, b], i, all) => i === 0 || +a > 334 && +all[0][1] < 334), "the gap between the panes is on the fold", fold1);

  // Same band, different size: no redraw.
  await p.evaluate(() => { document.querySelector(".pane").dataset.mark = "1"; });
  await fold({ width: 700, height: 951 });
  ck(await p.evaluate(() => document.querySelector(".pane")?.dataset.mark === "1"), "resizing within the open band does not redraw");

  // A sheet and the rest timer ride through a fold.
  await act(p, "how", '[data-i="0"]'); await see(p, "Works");
  await fold(CLOSED);
  ck(await p.locator("#sheet").isVisible(), "an open sheet stays open when the phone closes");
  await p.locator("#sheet [data-close]").first().click();
  const w0 = p.locator('#lift0 .setrow.next input[data-f="weight"]');
  if (!(await w0.inputValue())) { await w0.fill("40"); await w0.blur(); }
  await act(p, "logSet", '[data-i="0"]'); await p.locator("#restchip button").first().waitFor();
  const t0 = await p.locator("#restchip b").innerText();
  await fold(OPEN);
  ck(await p.locator("#restchip button").first().isVisible(), "the rest timer keeps running through an unfold", t0);
  const rc = await p.locator("#restchip").boundingBox();
  ck(rc.x > 334, "and sits in the right pane, off the fold", JSON.stringify(rc));

  // Back to closed: one column again, in the original order; sideways open gives two columns for a session.
  await fold(SIDE);
  ck(await p.evaluate(() => document.querySelector(".tp-wrap").dataset.cols === "2"), "open sideways, a session uses two columns");
  await fold(CLOSED);
  ck(!(await paned()) && (await order()) === before, "closing again puts the lifts back in one column, in order");
  const fin2 = await p.locator('[data-act="finishAsk"]').boundingBox();
  ck(inHeader(fin2), "and Finish is back up in the header when it closes", JSON.stringify(fin2));
  ck((await p.locator('#lift2 input[data-f="weight"]').first().inputValue()) === "55", "and the typed weight survives the round trip");

  // A filter picked on Plans survives an unfold.
  await p.goto(APP + "#plans"); await p.locator('[data-act="planFocus"]').nth(2).click();
  const on = await p.locator('[data-act="planFocus"].on').innerText();
  await fold(OPEN);
  ck((await p.locator('[data-act="planFocus"].on').innerText()) === on && (await paned()), "a plan filter you picked survives an unfold", on);

  // The Body screen: what you picked and the 3D view itself ride through a fold.
  await fold(CLOSED);
  await p.goto(APP + "#body");
  await p.waitForFunction(() => window.__body && window.__body.view && window.__body.state === "ready", null, { timeout: 30000 });
  await act(p, "bodyLayer", '[data-v="bone"]'); await act(p, "bodyPick", '[data-k="leg_bones"]'); await p.locator("#bodysel").waitFor();
  await p.evaluate(() => { window.__body.view.mark = 1; });
  await fold(OPEN);
  const same = () => p.evaluate(() => { const b = window.__body, c = document.querySelector("#bodystage .bcanvas"); return b.sel === "leg_bones" && b.layer === "bone" && !!b.view && b.view.mark === 1 && !!c && Math.abs(c.clientWidth - document.getElementById("bodystage").clientWidth) <= 2; });
  ck((await paned()) && (await same()), "unfolding on the Body screen keeps what you picked and the same 3D view, in two panes");
  const stg = await p.locator("#bodystage").boundingBox(), card = await p.locator("#bodysel").boundingBox();
  ck(stg.x + stg.width <= 334 && card.x >= 334, "the model sits left of the fold and its card right of it", JSON.stringify([stg, card]));
  await fold(CLOSED);
  ck(!(await paned()) && (await same()), "closing again puts it back in one column, model still drawn at the new width");
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
  const ctl = await p.locator("#bodystage .bctl.br").boundingBox(), chips = await p.locator("#bodystage .bctl.tl").boundingBox(), stg2 = await p.locator("#bodystage").boundingBox();
  ck((ctl.y > 245 || ctl.x + ctl.width <= 466 - 84) && chips.x + chips.width <= 466 - 84, "folded, the model's own buttons stay clear of the clock pill", JSON.stringify([ctl, chips]));
  ck(Math.abs(stg2.width - (466 - 32)) <= 2, "and the model's card still runs the full width of the folded screen", JSON.stringify(stg2));
  ck(p.errors.length === 0, "no page errors", p.errors.join(" | "));
} finally { await browser.close(); app.close(); }
console.log(`passed: ${count()}   failed: ${bad}`);
process.exit(bad ? 1 : 0);
