// Links strip and node panel: the only owner of #bar (the links strip #b-strip), the node panel #b-nav
// in .bar, the "⋯" menu #b-menu (phone) and the toast #b-toast. A node is selected — the panel (‹ · name and subline · buttons) and the strip
// at the bottom: a carousel of links (order nav.candOrder = S.candList, the current S.cand — .cur in the center), then "N hidden" and the leaves,
// with depth — chip opacity by distance from the center (depth). No selection — #bar is hidden, view and counters are a toast #b-toast under
// the .bar row (toast); the same toast carries the hint.say message (S.say). Platforms differ only in the #n-sub subline, CSS (m-only/m-hide,
// media query) and the swipe. Nobody calls the bar: barTick from the frame (gl.js) compares a state snapshot with the last one and redraws only what changed.
import { C, RM, PHONE, COARSE, PRIVATE, $, copyText, flash, el } from "./config.js";
import { S, visible } from "./state.js";
import { selPhase } from "./scene.js";
import { dname } from "./labels.js";
import { flyTo } from "./views.js";
import { deselect, flyNode } from "./sel.js";
import { openFile } from "./files.js";
import { candOrder, setCand, go, back, clearHistory } from "./nav.js";
import { view } from "./input.js";
import { ev } from "./perf.js";

const bar = $("bar"), strip = $("b-strip");
let user = false; // the strip was touched (finger, mouse, wheel) after its redraw — the end of scrolling picks a link
let nLinks = 0; // links in the strip of the selected node — "N" in #n-sub without a candidate
let meta = ""; // subline of the desktop panel after "k / N": kind · file · area · layer · changed · note

// ---------- snapshot and redraw ----------
// nodes — a new map (reload), leaves — the list of links and "N hidden" differ
const snap = () => ({ sel: S.sel, nodes: S.nodes, view: S.view, leaves: S.showLeaves, cand: S.cand, n: S.candList.length,
  counts: S.counts, hidden: S.hidden, phone: PHONE.matches, say: S.say });
let was = {};
function barTick() {
  const now = snap(), ch = (...ks) => ks.some((k) => now[k] !== was[k]);
  const node = ch("sel", "nodes", "view", "leaves", "phone");
  if (ch("sel")) closeMenu(); // the "⋯" menu is about the selected node
  if (node) renderNode();
  if (node || ch("cand", "n")) { markCand(node || ch("cand"), node); depth(); }
  if (ch("view", "counts", "hidden")) renderIdle();
  // the toast — no selection, the first counters (load) or a view change; a node got selected — remove it at once
  if (now.sel < 0 && now.counts && (ch("view") || !was.counts)) toast(true);
  else if (ch("sel") && now.sel >= 0) toast(false);
  if (now.say && ch("say")) toast(true, now.say.text); // say — as a toast, also with a selection
  was = now;
}

const renderNode = ev("renderNode", function renderNode() {
  const i = S.sel, on = i >= 0;
  bar.hidden = !on; $("b-nav").hidden = !on; // no selection — no strip (barH 0, the canvas goes to the bottom)
  user = false;
  if (!on) { strip.textContent = ""; return; }
  const n = S.nodes[i], has = !!n.path;
  $("n-title").textContent = dname(n); $("n-title").title = n.path || n.id; // the path — on hover (there is no path field)
  // kind · file name if the label is an alias · area · layer · changed · note; on the desktop — in #n-sub after "k / N" (markCand),
  // not shown on a phone
  meta = [n.kind, n.alias && n.alias !== n.label ? n.label : "", [n.area, n.layer, n.changed].filter(Boolean).join(" · "), n.note]
    .filter(Boolean).join(" · ");
  // a structure-only layer: no OPEN at all (the server refuses its files too); COPY copies the path inside the workspace
  $("n-open").hidden = PRIVATE.has(n.layer);
  $("n-open").disabled = !has; $("n-copy").disabled = $("m-copy").disabled = !has;
  for (const b of $("m-views").children) b.lastChild.textContent = b.dataset.view === S.view ? "✓" : ""; // the current view
  nLinks = 0;
  if (S.off.has("bar")) { strip.textContent = ""; return; } // measurement switch: the name line only
  const order = candOrder(i); nLinks = order.length;
  // carousel: links in arrow order; neighbors hidden by the leaves rule — after a separator, by name, up to LEAVES_MAX.
  // Built in a fragment and put into the strip with one append (a hub has hundreds of chips)
  const fr = document.createDocumentFragment();
  for (const j of order) fr.append(link(S.nodes[j]));
  const hid = [...S.adj[i]].filter((j) => !visible(j)).map((j) => S.nodes[j])
    .sort((a, b) => dname(a).localeCompare(dname(b), "en"));
  if (hid.length) {
    fr.append(sep(`${hid.length} hidden`));
    hid.slice(0, C.LEAVES_MAX).forEach((m) => fr.append(link(m, true)));
    if (hid.length > C.LEAVES_MAX) fr.append(sep(`+${hid.length - C.LEAVES_MAX} more`));
  }
  strip.textContent = "";
  strip.append(fr);
  strip.scrollLeft = 0; // no current link — the strip at its start
});
function link(m, leaf = false) {
  const e = el("span", leaf ? "b-link leaf" : "b-link"), d = el("i");
  e.dataset.i = m.i; e.title = m.label;
  d.style.background = m.c;
  e.append(d, dname(m));
  return e;
}
const sep = (t) => el("span", "b-sep", t);

// the current link: .cur, "k / N", in the center of the strip (scrollIntoView).
// After a redraw (instant) — in place at once; a step by arrow/wheel — smoothly if the chip is not centered yet (1 px tolerance);
// on a phone (pointer: coarse) and with reduced motion — always at once: smooth scrolling over scroll-snap mandatory in iOS Safari
// hangs for seconds. A new .cur starts its rainbow animation — phase locked to selColor (scene.selPhase)
const markCand = ev("markCand", function markCand(center, instant = false) {
  if (S.off.has("bar")) return; // the strip is empty — nothing to mark
  let cur = null;
  for (const e of strip.children) {
    const on = e.classList.contains("b-link") && !e.classList.contains("leaf") && +e.dataset.i === S.cand;
    if (on && !e.classList.contains("cur")) selPhase(e);
    e.classList.toggle("cur", on); if (on) cur = e;
  }
  const k = S.candList.indexOf(S.cand);
  const pos = (S.cand >= 0 && k >= 0 ? `${k + 1} / ${S.candList.length}` : "") || nLinks;
  // phone — "view · k / N", without a candidate — "view · N"; desktop — "k / N · kind · file · …" (meta)
  $("n-sub").textContent = PHONE.matches ? `${S.view} · ${pos}` : [pos, meta].filter((t) => t !== "").join(" · ");
  if (!cur || !center) return;
  const r = strip.getBoundingClientRect(), q = cur.getBoundingClientRect();
  if (Math.abs(q.left + q.width / 2 - (r.left + r.width / 2)) <= 1) return; // already centered: scrollLeft equals the target
  cur.scrollIntoView({ inline: "center", block: "nearest", behavior: instant || RM || COARSE.matches ? "instant" : "smooth" });
});

function renderIdle() {
  const v = document.querySelector(`.view[data-view="${S.view}"]`).textContent;
  const c = (S.counts || "— files · — links · — runs") + (S.hidden ? ` · ${S.hidden} hidden` : "");
  idleText = `${v} · ${c}`; // toast text (the view — the chip label, in capitals)
  if (!toastMsg) $("b-toast").textContent = idleText; // a counters toast — fresh numbers; do not touch a say message
}

// pop-up counters (no selection): show for C.TOAST_MS, then fade in C.TOAST_FADE_MS (reduced motion —
// at once) and hidden; showing again restarts the count; toast(false) — remove now. msg — a say message instead of the counters
let toastT = 0, idleText = "", toastMsg = null;
function toast(on, msg = null) {
  const t = $("b-toast");
  clearTimeout(toastT);
  t.style.transition = "none"; t.style.opacity = "";
  t.hidden = !on;
  if (!on) return;
  toastMsg = msg; t.textContent = msg ?? idleText;
  toastT = setTimeout(() => {
    t.style.transition = RM ? "none" : `opacity ${C.TOAST_FADE_MS}ms`; t.style.opacity = "0";
    toastT = setTimeout(() => { t.hidden = true; }, RM ? 0 : C.TOAST_FADE_MS);
  }, C.TOAST_MS);
}

// strip depth (both platforms, the strip is visible): the chip closest to the strip center (as settle) is opaque, the others by
// distance in chips C.STRIP_DEPTH; chips at 0 stay in the flow — scrolling and snap are unchanged. Writes only what changed
let depthRaf = 0;
function depth() {
  depthRaf = 0;
  if (bar.hidden) return;
  const kids = strip.children, r = strip.getBoundingClientRect(), c = r.left + r.width / 2, D = C.STRIP_DEPTH;
  let k0 = 0, bd = Infinity;
  for (let k = 0; k < kids.length; k++) { // chips left to right: distance to the center falls, then grows — stop looking
    const q = kids[k].getBoundingClientRect(), d = Math.abs(q.left + q.width / 2 - c);
    if (d > bd) break;
    bd = d; k0 = k;
  }
  for (let k = 0; k < kids.length; k++) {
    const o = String(D[Math.min(Math.abs(k - k0), D.length - 1)]);
    if (kids[k].style.opacity !== o) kids[k].style.opacity = o;
  }
}

const closeMenu = () => document.body.classList.remove("menu-open");

// ---------- listeners ----------
// end of strip scrolling (finger, wheel): the link whose center is closest to the strip center becomes current; a leaf
// or a separator at the center — the strip stays where it stopped, the current link stays (a leaf is selected by a tap)
function settle() {
  if (!user) return; // our own scrolling (redraw, scrollIntoView) is not a choice
  user = false;
  const r = strip.getBoundingClientRect(), c = r.left + r.width / 2;
  let best = null, bd = Infinity;
  for (const e of strip.children) {
    const q = e.getBoundingClientRect(), d = Math.abs(q.left + q.width / 2 - c);
    if (d < bd) { bd = d; best = e; }
  }
  if (best && best.classList.contains("b-link") && !best.classList.contains("leaf")) setCand(+best.dataset.i);
}

function startBar() {
  // tap/click: not current — make it current, current — go there (as ↑), a leaf — select the leaf and FLY TO
  strip.addEventListener("click", (e) => {
    const el = e.target.closest(".b-link");
    if (!el) return;
    const i = +el.dataset.i;
    if (el.classList.contains("leaf")) flyNode(i);
    else if (S.cand === i) go(i);
    else setCand(i);
  });
  strip.addEventListener("pointerdown", () => { user = true; });
  strip.addEventListener("touchstart", () => { user = true; }, { passive: true });
  strip.addEventListener("wheel", (e) => { // the wheel (desktop) scrolls sideways
    e.preventDefault(); user = true;
    strip.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  }, { passive: false });
  // scrollend: Chrome 114, Firefox 109, Safari and iOS Safari 26.2 (MDN BCD); older — BAR_SCROLL_IDLE_MS of quiet after scroll
  if ("onscrollend" in window) strip.addEventListener("scrollend", settle);
  else { let t = 0; strip.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(settle, C.BAR_SCROLL_IDLE_MS); }); }

  // the node panel (COPY, FLY, × buttons — desktop) and the "⋯" menu (phone). ‹ — back in history, without history — deselect
  strip.addEventListener("scroll", () => { if (!depthRaf) depthRaf = requestAnimationFrame(depth); }, { passive: true });
  $("n-back").onclick = () => { if (!back()) { deselect(); clearHistory(); } };
  $("n-open").onclick = () => S.sel >= 0 && openFile(S.nodes[S.sel]);
  $("n-fly").onclick = () => S.sel >= 0 && flyTo(S.sel);
  $("n-x").onclick = deselect;
  $("n-more").onclick = () => document.body.classList.toggle("menu-open");
  document.addEventListener("pointerdown", (e) => { // a tap outside the menu closes it (as the areas sheet, input.js)
    if (document.body.classList.contains("menu-open") && !$("b-menu").contains(e.target) && !$("n-more").contains(e.target)) closeMenu();
  }, true);
  for (const id of ["n-copy", "m-copy"]) $(id).onclick = () => { // COPY of the panel (desktop) and of the "⋯" menu (phone)
    const n = S.nodes[S.sel];
    if (n && n.path) copyText(n.path).then(() => flash($(id), "COPIED"), () => flash($(id), "NO ACCESS"));
  };
  $("m-x").onclick = () => { deselect(); clearHistory(); };
  // a tap on an item closes the menu
  $("b-menu").addEventListener("click", (e) => { if (e.target.closest("button")) closeMenu(); });
  for (const v of document.querySelectorAll(".views .view")) { // view items — from the chips of the views row (a tap — as on the chip)
    const b = el("button", "", v.textContent); b.dataset.view = v.dataset.view; b.append(el("b"));
    b.onclick = () => view(b.dataset.view);
    $("m-views").append(b);
  }

  // phone: a swipe down the bar by BAR_CLOSE_PX — deselect (sideways is strip scrolling)
  let p0 = null;
  bar.addEventListener("touchstart", (e) => {
    p0 = PHONE.matches && S.sel >= 0 && e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null;
  }, { passive: true });
  bar.addEventListener("touchend", (e) => {
    if (!p0) return;
    const t = e.changedTouches[0], dx = t.clientX - p0[0], dy = t.clientY - p0[1];
    p0 = null;
    if (dy > C.BAR_CLOSE_PX && dy > Math.abs(dx)) deselect();
  });
  bar.addEventListener("touchcancel", () => { p0 = null; });
  barTick();
}

export { startBar, barTick, closeMenu };
