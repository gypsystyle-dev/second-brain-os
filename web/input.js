// Input: hit testing, mouse, touch, pinch, dragging, keys, toolbar buttons, the areas sheet and the viewer on a phone
// (buttons and gestures of the bottom bar live in bar.js).
import { C, VIEWS, $, copyText, flash } from "./config.js";
import { S, out, store } from "./state.js";
import { THREE, canvas, stage, ortho, persp, camera, flatCtl, orbitCtl, nodePts, pulsePts, worldPx, setHover, updateHot, selPhase } from "./scene.js";
import { resize, fit, setView, relayout, syncSpin } from "./views.js";
import { grab, dragTo, drop } from "./layouts.js";
import { select, deselect, flyNode } from "./sel.js";
import { showFile, closeFile, openSearch, closeSearch, search, choose } from "./files.js";
import { onKey, clearHistory, quiet as navQuiet } from "./nav.js";

// ---------- hover and selection ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();

function pickAt([x, y], hit = C.HIT_PX) {
  ndc.set((x / S.w) * 2 - 1, -(y / S.h) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const wp = worldPx();
  ray.params.Points.threshold = (C.R_MAX + hit) * wp * 1.5;
  let best = -1, bestD = Infinity;
  for (const h of ray.intersectObject(nodePts)) {
    const n = S.nodes[h.index], lim = Math.max(n.r * S.scl[h.index], C.MIN_PX / 2 * wp) + hit * wp;
    if (h.distanceToRay > lim || out(n)) continue;
    // closer to the camera wins; in a flat view — closer to the ray
    const score = camera === ortho ? h.distanceToRay / lim : h.distance + h.distanceToRay;
    if (score < bestD) { bestD = score; best = h.index; }
  }
  return best;
}

function hoverAt(m) { setHover(pickAt(m)); }

// ---------- interface ----------
function setupUI() {
  document.querySelectorAll(".view").forEach((el) => { el.onclick = () => view(el.dataset.view); });
  const bBloom = $("b-bloom"), bMotion = $("b-motion");
  bMotion.classList.toggle("on", S.motion);
  document.body.classList.toggle("still", !S.motion); // static selection color (style.css body.still)
  bBloom.onclick = () => { S.bloom = !S.bloom; bBloom.classList.toggle("on", S.bloom); S.dirty = true; };
  bMotion.onclick = () => {
    S.motion = !S.motion; bMotion.classList.toggle("on", S.motion);
    document.body.classList.toggle("still", !S.motion);
    // the CSS rainbow restarts for every consumer at once — phase locked to scene.selColor; per-consumer phases restart too
    if (S.motion) { selPhase(); stage.querySelectorAll(".cand, .b-link.cur").forEach((e) => selPhase(e)); }
    updateHot(); // the line to the candidate — static color or the rainbow again
    syncSpin();
    if (!S.motion) { S.pulses.length = 0; pulsePts.visible = false; }
    S.dirty = true;
  };
  $("b-fit").onclick = () => { S.fly = null; fit(); };
  $("b-names").onclick = () => { S.names = !S.names; $("b-names").classList.toggle("on", S.names); S.dirty = true; };
  $("b-leaves").classList.toggle("on", S.showLeaves);
  $("b-leaves").onclick = toggleLeaves;
  $("b-full").onclick = () => { document.body.classList.toggle("full"); resize(); }; // canvas and camera — resize (and ResizeObserver)
  $("b-search").onclick = () => ($("search").hidden ? openSearch() : closeSearch());
  // a click outside the search (canvas, columns) closes it; the search button toggles it itself
  document.addEventListener("pointerdown", (e) => {
    if (!$("search").hidden && !$("search").contains(e.target) && !$("b-search").contains(e.target)) closeSearch();
  }, true);

  $("v-x").onclick = closeFile;
  $("v-raw").onclick = () => { S.raw = !S.raw; showFile(); };
  $("v-copy").onclick = () => {
    const n = S.file;
    if (n && n.path) copyText(n.path).then(() => flash($("v-copy"), "COPIED"), () => flash($("v-copy"), "NO ACCESS"));
  };
  // a link to a map node inside a document: close the viewer -> FLY TO -> the node in the bar
  $("v-md").addEventListener("click", (e) => {
    const a = e.target.closest("a.md-node");
    if (!a) return;
    e.preventDefault();
    const n = S.byId.get(a.dataset.id);
    if (n) { closeFile(); flyNode(n.i); }
  });

  const q = $("q");
  q.addEventListener("input", search);
  q.addEventListener("keydown", (e) => {
    const items = [...$("results").children];
    const i = items.findIndex((li) => li.classList.contains("act"));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const j = Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      items.forEach((li, k) => li.classList.toggle("act", k === j));
    } else if (e.key === "Enter" && items.length) {
      choose(S.byId.get(items[Math.max(0, i)].dataset.id));
    }
  });

  // a press on a node in links is caught on the stage in the capture phase, before OrbitControls on the canvas; first finger,
  // left mouse button. No grab yet (grab used to warm the simulation for ~100 frames after every tap) — only S.press;
  // the mouse grabs the node in pointermove after DRAG_SLOP, a finger never drags nodes (moving it turns the camera)
  stage.addEventListener("pointerdown", (e) => {
    const touch = e.pointerType !== "mouse";
    // grab is only called with touch = false now — this branch never fires; kept until the next input change
    if (S.drag && S.drag.touch && e.target === canvas) { // a second finger while dragging — the node is dropped, pinch zoom as usual
      const d = S.drag; drop();
      // shortcut: OrbitControls never saw the first finger — hand it to the internal r170 handler; re-check when three is updated
      (camera === ortho ? flatCtl : orbitCtl)._onPointerDown({ pointerId: d.id, pointerType: "touch", button: 0, pageX: d.page[0], pageY: d.page[1] });
      return;
    }
    if (e.target !== canvas || S.ptrs.size || S.view !== "links" || S.trans || camera !== persp || (!touch && e.button !== 0)) return;
    const m = [e.offsetX, e.offsetY], i = pickAt(m, touch ? C.HIT_PX_TOUCH : C.HIT_PX);
    if (i < 0) return;
    S.press = { i, m, touch, page: [e.pageX, e.pageY], pid: e.pointerId };
  }, true);
  // hover — mouse only: a finger dragging the graph does not highlight nodes
  canvas.addEventListener("pointermove", (e) => {
    const p = S.press;
    if (p && !S.drag && e.pointerId === p.pid) { // a finger — the press is forgotten; a mouse past DRAG_SLOP — grab
      if (p.touch) S.press = null;
      else if (Math.hypot(e.pageX - p.page[0], e.pageY - p.page[1]) > C.DRAG_SLOP) {
        S.press = null;
        grab(p.i, p.pid, p.m, false);
        S.drag.page = p.page;
        canvas.setPointerCapture(p.pid);
      }
    }
    if (S.drag && e.pointerId === S.drag.id) { dragTo([e.offsetX, e.offsetY]); S.drag.page = [e.pageX, e.pageY]; }
    else if (e.pointerType === "mouse") S.mouse = [e.offsetX, e.offsetY];
  });
  canvas.addEventListener("pointerleave", () => { S.mouse = null; S.press = null; if (!S.drag) setHover(-1); });
  canvas.addEventListener("pointerdown", (e) => {
    S.ptrs.add(e.pointerId);
    S.down = S.ptrs.size > 1 ? null : [e.offsetX, e.offsetY]; // a second finger — a pinch, no tap
  });
  canvas.addEventListener("pointercancel", (e) => { S.ptrs.delete(e.pointerId); S.down = null; S.press = null; if (S.drag && e.pointerId === S.drag.id) drop(); });
  canvas.addEventListener("pointerup", (e) => {
    S.ptrs.delete(e.pointerId);
    S.press = null; // a press without a grab — the usual tap test follows
    if (S.drag && e.pointerId === S.drag.id) drop(); // no further move — an ordinary click: select
    if (!S.down || S.trans) { S.down = null; return; }
    const touch = e.pointerType !== "mouse";
    const moved = Math.hypot(e.offsetX - S.down[0], e.offsetY - S.down[1]) > (touch ? C.TAP_SLOP : C.CLICK_SLOP);
    S.down = null;
    if (moved || e.button !== 0) return;
    const i = pickAt([e.offsetX, e.offsetY], touch ? C.HIT_PX_TOUCH : C.HIT_PX);
    // a second click or tap on the selected node flies to it; a double tap on a node flies too, not fit
    if (i >= 0 && i === S.sel) { S.lastTap = null; flyNode(i); return; }
    if (touch && i < 0) { // a double tap on empty space — fit
      const t = S.lastTap, now = performance.now();
      S.lastTap = [e.offsetX, e.offsetY, now];
      if (t && now - t[2] < C.DTAP_MS && Math.hypot(e.offsetX - t[0], e.offsetY - t[1]) < 3 * C.TAP_SLOP) {
        S.lastTap = null; S.fly = null; fit(); return;
      }
    }
    i >= 0 ? select(i) : deselect(); // a node — select, empty space — deselect
  });
  setupSheets();
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  // keys: ⌘K/Ctrl+K — search, Esc — viewer -> search -> selection, / — search,
  // 1–5 — view, L — leaves; arrows, Backspace, Enter — along the links of the selected node (nav.js)
  document.addEventListener("keydown", (e) => {
    if (onKey(e)) { e.preventDefault(); return; }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault(); $("search").hidden ? openSearch() : closeSearch();
    } else if (e.key === "Escape") {
      if (!$("viewer").hidden) closeFile();
      else if (!$("search").hidden) closeSearch();
      else { deselect(); clearHistory(); }
    } else if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      e.preventDefault(); openSearch();
    } else if (e.key >= "1" && e.key <= String(VIEWS.length) && document.activeElement !== q && !e.metaKey && !e.ctrlKey && !e.altKey) {
      view(VIEWS[+e.key - 1]);
    } else if (e.code === "KeyL" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      toggleLeaves(); // by key code — works in any keyboard layout
    }
  });
}

// phone: the areas sheet (the "Areas ▾" button, a tap outside closes it) and a swipe down on the file viewer
function setupSheets() {
  $("b-areas").onclick = () => $("b-areas").classList.toggle("on", document.body.classList.toggle("areas-open"));
  document.addEventListener("pointerdown", (e) => {
    if (document.body.classList.contains("areas-open") && !$("chips").contains(e.target) && !$("b-areas").contains(e.target)) closeAreas();
  }, true);

  // OPEN: a swipe down from the header (or from the top of text scrolled to the top) closes the viewer
  const viewer = $("viewer"), body = $("v-body");
  let vy0 = null, vdy = 0;
  viewer.addEventListener("touchstart", (e) => {
    vy0 = e.touches.length === 1 && ($("v-head").contains(e.target) || body.scrollTop <= 0) ? e.touches[0].clientY : null; vdy = 0;
  }, { passive: true });
  viewer.addEventListener("touchmove", (e) => {
    if (vy0 == null) return;
    vdy = e.touches[0].clientY - vy0;
    if (vdy > 0) { e.preventDefault(); viewer.style.transform = `translateY(${vdy}px)`; }
  }, { passive: false });
  const vend = () => {
    if (vy0 == null) return;
    vy0 = null; viewer.style.transform = "";
    if (vdy > C.BAR_CLOSE_PX) closeFile();
  };
  viewer.addEventListener("touchend", vend);
  viewer.addEventListener("touchcancel", () => { vdy = 0; vend(); });
}

// leaves: show everything / only the main nodes; localStorage remembers the choice (private window — hidden by default)
function toggleLeaves() {
  S.showLeaves = !S.showLeaves;
  $("b-leaves").classList.toggle("on", S.showLeaves);
  store("sbos-leaves", S.showLeaves ? "1" : "0");
  relayout();
  navQuiet(); // the list of links changes — the current link is cleared
  refresh();
}

// showing the selected leaf (S.reveal) depends on the view and on leaves — select again; barTick redraws the bar from its snapshot
const refresh = () => { if (S.sel >= 0) select(S.sel); };
function view(v) { setView(v); refresh(); }

function closeAreas() { document.body.classList.remove("areas-open"); $("b-areas").classList.remove("on"); }

export { hoverAt, setupUI, closeAreas, view };
