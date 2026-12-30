// Wide and folding screens (iPhone Duo and the like).
// Under 640 wide nothing here changes the page: one column, exactly as on a phone.
// 640-759 (Duo open): two panes, the gap between them on the fold in the middle.
// 760 and up (Duo open sideways): three columns.
// The panes are made by moving a screen's own blocks, so a fold or unfold keeps
// everything on the page as it was: typed text, open sections, where you were.

export const band = (w = innerWidth) => (w < 640 ? 0 : w < 760 ? 1 : 2);
const COLS = [1, 2, 3];
// Screens whose cards need more than a third of the open-sideways screen: a month of 44-wide days, a lift card with its steppers.
const MAXCOLS = { calendar: 2, log: 2, plans: 2, body: 2, trends: 2 };
// Blocks that stay where they are: things pinned to the screen, and spacers for them.
const STAY = (el) => el.classList.contains("top") || el.id === "restchip" || el.classList.contains("restspace");
// Blocks that belong with the one before them: a section's content with its heading, an open day with its day.
const JOINS = (el) => el.classList.contains("edopen") || el.classList.contains("acts");

/** Group a screen's blocks into units: a section heading and what follows it, or one card. */
function units(items) {
  const out = [];
  for (const el of items) {
    const last = out[out.length - 1], head = el.classList.contains("tp-sect");
    // A section runs from its heading to the next heading.
    if (!head && last && (last.sect || JOINS(el))) last.els.push(el);
    else out.push({ els: [el], sect: head });
  }
  return out;
}

/** Split units in reading order into n runs of about equal height (like the pages of a book). */
function book(us, n) {
  const h = us.map((u) => u.h), total = h.reduce((a, b) => a + b, 0), out = [];
  let col = 0, acc = 0;
  us.forEach((u, i) => {
    const left = us.length - i;                       // never leave a later column with nothing
    if (col < n - 1 && acc > 0 && (acc + u.h / 2 > (total * (col + 1)) / n || left <= n - 1 - col)) { col++; }
    out.push(col); acc += u.h;
  });
  return out;
}

// Screen by screen, which column each unit goes in. Anything not listed reads like a book.
const PLACE = {
  // Today (Kevin, Dec 20). Two panes: left is what to do now, that day's lifts, then "Also today"; right is the
  // week, then Coach, cardio and the rest. Three columns: the session; the week and Coach; everything else.
  today(us, n) {
    const d = us.findIndex((u) => u.detail), hero = us.findIndex((u) => u.els[0].classList.contains("hero"));
    if (d < 0 || hero < 0) return book(us, n);
    const week = (u) => u.els.some((e) => e.classList.contains("wkstrip")), coach = (u) => u.els[0].classList.contains("coachcard");
    const also = (u) => u.els[0].classList.contains("alsotoday");
    return us.map((u, i) => {
      if (week(u)) u.rank = -1;                       // the week heads its column, above Coach
      if (u.detail || i <= hero) return 0;
      if (n === 2) return also(u) ? 0 : 1;
      return week(u) || coach(u) ? 1 : 2;
    });
  },
  // A session: lifts across the panes in order, 1 | 2, 3 | 4, so the one you are on is near the top.
  log(us, n) {
    let k = 0; const hs = new Array(n).fill(0);
    return us.map((u) => {
      const lift = u.els[0].classList.contains("lift");
      const c = lift ? k++ % n : u.els[0].classList.contains("glass") && k === 0 ? 0 : hs.indexOf(Math.min(...hs));
      hs[c] += u.h; return c;
    });
  },
  // Body: the model on the left, everything you read about it on the right.
  body(us, n) {
    const at = us.findIndex((u) => u.els.some((e) => e.classList.contains("bstage")));
    if (at < 0) return book(us, n);
    return us.map((u, i) => (i <= at || u.els[0].classList.contains("blegend") ? 0 : n === 2 ? 1 : i % 2 ? 2 : 1));
  },
  // Trends: the graph and the muscle list on the left, what stands out on the right.
  trends(us, n) {
    const at = us.findIndex((u) => u.sect);
    return us.map((u, i) => (at < 0 || i < at ? 0 : /^Every muscle/.test(u.els[0].textContent) ? 0 : 1));
  },
  // Plan editor: the days on the left, the open day's lifts beside them (panes() splits the open list off its day).
  editor(us, n) {
    return us.some((u) => u.split) ? us.map((u) => (u.split ? 1 : 0)) : book(us, n);
  },
};

/** Lay out the current screen for this width. Safe to call again: it starts from the original order. */
export function panes(name) {
  const wrap = document.querySelector("#app .tp-wrap");
  if (!wrap) return;
  // Back to one column, in the original order.
  const old = wrap.querySelector(":scope > .panes");
  if (old) {
    const els = [...old.querySelectorAll(":scope > .pane > *")].sort((a, b) => a.dataset.ord - b.dataset.ord);
    els.forEach((el) => wrap.insertBefore(el, old));
    old.remove();
  }
  const n = Math.min(COLS[band()], MAXCOLS[name] || 3);
  wrap.classList.toggle("paned", n > 1);
  wrap.dataset.cols = n;
  if (n < 2) return;
  const items = [...wrap.children].filter((el) => !STAY(el));
  if (items.length < 1) return;
  items.forEach((el, i) => { el.dataset.ord = i; });
  let us = units(items);
  // The editor's open day: its lifts go beside the list of days.
  if (name === "editor") {
    const i = us.findIndex((u) => u.els.some((e) => e.classList.contains("edopen")));
    if (i >= 0) { const u = us[i], at = u.els.findIndex((e) => e.classList.contains("edopen")); us.splice(i, 1, { els: u.els.slice(0, at) }, { els: u.els.slice(at), split: 1 }); }
  }
  // Today: the day's lift list leaves the week section so it can sit under the hero.
  if (name === "today") {
    const i = us.findIndex((u) => u.els.some((e) => e.classList.contains("wkdetail")));
    if (i >= 0) {
      const u = us[i], at = u.els.findIndex((e) => e.classList.contains("wkdetail"));
      us.splice(i, 1, ...[{ els: u.els.slice(0, at) }, { els: [u.els[at]], detail: 1 }, { els: u.els.slice(at + 1) }].filter((x) => x.els.length));
    }
  }
  us.forEach((u) => { u.h = u.els.reduce((a, e) => a + e.getBoundingClientRect().height, 0) + 14; });
  const where = (PLACE[name] || book)(us, n);
  const box = document.createElement("div");
  box.className = "panes";
  const cols = Array.from({ length: n }, () => { const p = document.createElement("div"); p.className = "pane"; box.appendChild(p); return p; });
  const first = items[0];
  wrap.insertBefore(box, first);
  // Units go in reading order, except where a screen ranks one ahead of the others in its column.
  us.map((u, i) => i).sort((a, b) => (us[a].rank || 0) - (us[b].rank || 0) || a - b)
    .forEach((i) => us[i].els.forEach((el) => cols[Math.min(where[i], n - 1)].appendChild(el)));
  // An empty pane is dropped from the right, so nothing ends up centred on the fold.
  cols.forEach((p) => { if (!p.children.length) p.classList.add("empty"); });
}

/** Folded Duo (466 wide, upright): iOS draws the clock in a pill down the right edge, about 84 wide and 235 tall.
 *  The page runs the full width. The header's buttons move into a column in the strip under the pill, and only
 *  blocks that start beside the pill or that column stop short of the strip. Unfolding or turning puts them back. */
const PILL = 245;
export function clearPill() {
  const wrap = document.querySelector("#app .tp-wrap");
  if (!wrap) return;
  const top = wrap.querySelector(":scope > .top");
  // Put any column's buttons back in the header they came from (a redraw makes a new header: then the old ones just go).
  for (const old of document.querySelectorAll(".duorail")) {
    if (old._top && old._top.isConnected) [...old.children].forEach((b) => old._top.appendChild(b));
    old.remove();
  }
  const on = window.duoCheck ? window.duoCheck() : document.documentElement.hasAttribute("data-duo");
  // Folded upright the header keeps its buttons, left of the clock (Kevin, Dec 24, as in the TPRC hub): nothing floats.
  // Open sideways they go in a column pinned under the clock, and the page is padded for it (CSS, data-duowide).
  const wide = on && innerWidth >= 640;
  document.documentElement.toggleAttribute("data-duowide", wide);
  const zone = on ? PILL : 0;
  if (wide && top) {
    const who = top.querySelector(":scope > .who"), after = [];
    let seen = !who;
    for (const c of [...top.children]) { if (c === who) { seen = true; continue; } if (seen) after.push(c); }
    if (after.length) {
      const rail = document.createElement("div");
      rail.className = "duorail";
      rail._top = top;
      after.forEach((c) => rail.appendChild(c));
      document.body.appendChild(rail);
    }
  }
  for (const el of wrap.querySelectorAll("[data-pill]")) { el.style.maxWidth = ""; delete el.dataset.pill; }
  if (!on || wide) return;
  // Cards stay full width. Only the rows inside them that sit beside the pill or the button column move left,
  // so a card that starts up there looks like every other card once you are past its first lines.
  const limit = innerWidth - parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--duo-strip")) - 6;
  const block = (el) => { const d = getComputedStyle(el).display; return d !== "inline" && d !== "contents" && d !== "none"; };
  const shift = (el) => {
    const r = el.getBoundingClientRect(), need = r.right - limit;
    if (need <= 0) return;
    const s = getComputedStyle(el), extra = s.boxSizing === "border-box" ? 0 : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((a, k) => a + (parseFloat(s[k]) || 0), 0);
    el.style.maxWidth = `${Math.max(0, r.width - need - extra)}px`; el.dataset.pill = 1;
  };
  const fit = (el, depth) => {
    const r = el.getBoundingClientRect(), y0 = r.top + scrollY, y1 = r.bottom + scrollY;
    if (y0 >= zone || r.right <= limit || !block(el)) return;
    if (el.hasAttribute("data-underpill")) return;   // a picture that may run under the pill: it keeps its own buttons clear (the Body model)
    const kids = [...el.children].filter((c) => getComputedStyle(c).position !== "absolute" && getComputedStyle(c).position !== "fixed");
    const s = getComputedStyle(el), row = /grid/.test(s.display) || (/flex/.test(s.display) && !/column/.test(s.flexDirection));
    // A row of things (or a grid) moves as one piece; a stack of rows is looked at row by row.
    const leaf = row || !kids.length || kids.some((c) => !block(c)) || /^(BUTTON|INPUT|SELECT|TEXTAREA|IMG|SVG)$/i.test(el.tagName);
    if (y1 <= zone + 4 || depth >= 4 || leaf) shift(el);
    else kids.forEach((c) => fit(c, depth + 1));
  };
  for (const el of [...wrap.children]) {
    if (el.classList.contains("top") || el.classList.contains("duorail") || el.id === "restchip") continue;
    fit(el, 0);
  }
}

/** Tile grids that fit as many as they can per row: stretch the last row so it is never half empty. */
const GRIDS = ".tp-stats, .coachstats, .fgrid, .pals, .g2, .tiles, .wkstrip";
export function fillGrids(root = document) {
  for (const g of root.querySelectorAll(GRIDS)) {
    const kids = [...g.children].filter((k) => !k.hidden && getComputedStyle(k).display !== "none");
    g.style.gridTemplateColumns = ""; kids.forEach((k) => { k.style.gridColumn = ""; });
    if (getComputedStyle(g).display !== "grid" || kids.length < 2) continue;
    const c = getComputedStyle(g).gridTemplateColumns.split(" ").filter((t) => parseFloat(t) > 0.5).length;
    const r = kids.length % c;
    if (!r || c < 2) continue;
    if (c % r === 0) { kids.slice(-r).forEach((k) => { k.style.gridColumn = `span ${c / r}`; }); continue; }
    // e.g. 3 to a row with 2 left over: use 6 narrow columns, tiles take 2 and the last two take 3.
    g.style.gridTemplateColumns = `repeat(${c * r}, minmax(0, 1fr))`;
    kids.forEach((k, i) => { k.style.gridColumn = `span ${i >= kids.length - r ? c : r}`; });
  }
}

/** Folding or unfolding fires resize. Re-lay the screen when the width crosses a band, keeping your place. */
export function watchFold(getName) {
  let last = band(), wait = false, t;
  const typing = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
  const redo = () => {
    fillGrids(); clearPill();
    const b = band();
    if (b === last && !wait) return;
    if (typing()) { wait = true; return; }        // never move things under a keyboard; do it when you leave the field
    wait = false; last = b;
    // Keep the block you were looking at in the same spot.
    const wrap = document.querySelector("#app .tp-wrap"), blocks = wrap ? [...wrap.querySelectorAll(":scope > *:not(.panes), :scope > .panes > .pane > *")] : [];
    const seen = blocks.filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > 8 && r.height > 0; }).sort((a, b) => (a.dataset.ord || 0) - (b.dataset.ord || 0))[0];
    const at = seen ? seen.getBoundingClientRect().top : 0, y = scrollY;
    panes(getName());
    fillGrids(); clearPill();
    if (seen && y > 0) scrollTo(0, Math.max(0, scrollY + seen.getBoundingClientRect().top - at));
    document.documentElement.dataset.band = b;
  };
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(redo, 250); });
  // After a fold or turn iOS can keep the old height, so pinned bars (the rest timer) scroll with the page.
  // Keep --ih at the real height and nudge the scroll position so iOS re-lays fixed things (Tally's fix).
  const vh = () => {
    document.documentElement.style.setProperty("--ih", innerHeight + "px");
    if (typing()) return;
    const x = scrollX, y = scrollY; scrollTo(x, y + 1); scrollTo(x, y);
  };
  const settle = () => [60, 350, 900].forEach((ms) => setTimeout(() => { vh(); clearPill(); }, ms));
  addEventListener("orientationchange", settle); addEventListener("pageshow", settle);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) settle(); });
  if (window.visualViewport) visualViewport.addEventListener("resize", () => document.documentElement.style.setProperty("--ih", innerHeight + "px"));
  // Only the Duo needs the nudge on resize. Elsewhere (Safari's toolbar collapsing while you scroll fires resize)
  // a scrollTo would cut off momentum scrolling, so just keep --ih current.
  const duo = () => document.documentElement.hasAttribute("data-duophone");
  addEventListener("resize", () => { if (duo()) settle(); else document.documentElement.style.setProperty("--ih", innerHeight + "px"); });
  vh();
  // iOS moved the folded Duo's status bar (top bar <-> right-hand pill): put the header buttons where they belong.
  addEventListener("duochange", () => { fillGrids(); clearPill(); });
  document.addEventListener("focusout", () => setTimeout(() => { if (wait && !typing()) redo(); }, 50));
  document.documentElement.dataset.band = last;
}
