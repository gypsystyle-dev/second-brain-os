// Second Brain OS on three.js r170 (WebGL): entry point — loading the map, phone tabs, init, header and chips, the frame.
// Modules (map — docs/CODEMAP.md): config -> state -> scene -> labels -> layouts -> views -> pulses -> sel -> files -> nav -> bar -> input -> gl.
// A new map build is picked up without reloading the page (load/reload); start-up phases are marked os:* (printed with ?perf);
// ?perf also turns on the frame profiler (perf.js) and window.__os; ?perf&bisect — the on-device bisect (bisect.js).
import { C, VIEWS, LAYERS, PRIVATE, PHONE, COARSE, $, el, fetchJSON } from "./config.js";
import { S, out } from "./state.js";
import { THREE, stage, ortho, persp, camera, flatCtl, orbitCtl, composer, bloomPass, U, nodePts, pulsePts, scene, renderer, build, toScreen, setHover, hotSeg, selLive, tintHot, updateHot } from "./scene.js";
import { showView, placeLabels, toggleIso, placeTip } from "./labels.js";
import { layoutFlat, flatFromBrain, stepSim, computeLayouts } from "./layouts.js";
import { nodeRadius } from "./flat.js";
import { resize, fit, setView, stepTrans, stepFly, countHidden } from "./views.js";
import { pulses, waves, startActivity } from "./pulses.js";
import { select, deselect, flyNode } from "./sel.js";
import { debugEntry } from "./files.js";
import { hoverAt, setupUI, closeAreas } from "./input.js";
import { tick as navTick, quiet as navQuiet, clearHistory, cycle } from "./nav.js";
import { startPanels, setBrain } from "./panels.js";
import { startBar, barTick, closeMenu } from "./bar.js";
import { P, ph } from "./perf.js";

// ---------- start-up timing: marks always, output only with ?perf ----------
// mark(p, "x") — mark p+"x"; span(p, name, from, to) — measure p+name between marks p+from and p+to. p — "os:" (start) or "os:re:" (reload)
const PERF = new URLSearchParams(location.search).has("perf");
const SIM = new URLSearchParams(location.search).has("sim"); // ?sim — lay out links by simulation in the browser even if brain.json has positions
const mark = (p, k) => performance.mark(p + k);
const span = (p, name, a, b) => performance.measure(p + name, p + a, p + b);
let framed = false;
// os:ready and os:first-frame — from the page time origin; after the first frame (all os:* ready) — one table and a ready line
function perfReport() {
  const last = new Map(); // start-up measures (without os:re:): the last one per name
  for (const m of performance.getEntriesByType("measure")) if (m.name.startsWith("os:") && !m.name.startsWith("os:re:") && !m.name.startsWith("os:ev:")) last.set(m.name, m);
  console.table([...last.values()].sort((a, b) => a.startTime - b.startTime).map((m) => ({ name: m.name, duration: Math.round(m.duration) })));
  console.log(`[perf] ready ${Math.round(last.get("os:ready").duration)} ms`);
}

// ---------- loading ----------
mark("os:", "fetch0");
fetchJSON("/data/brain.json", { required: true, parse: (t) => { mark("os:", "fetch1"); const brain = JSON.parse(t); mark("os:", "parse1"); return brain; } })
  .then(init)
  .catch((e) => { setBrain(null); console.warn(e.message); });
startBar();
startPanels({
  fly: (id) => { const n = S.byId.get(id); if (n && nodePts) { setTab("center"); flyNode(n.i); } },
  onData: (p) => { S.panels = p; },
});

// ---------- phone: tabs "Today · Graph · Tasks"; not "Graph" — rendering is paused ----------
const offTab = () => PHONE.matches && document.body.dataset.tab !== "center";
function wake() {
  if (!nodePts || S.raf || document.hidden || offTab()) return;
  S.last = performance.now(); S.dirty = true; S.raf = requestAnimationFrame(frame);
}
function setTab(t) {
  document.body.dataset.tab = t;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  if (t !== "center") closeAreas();
  closeMenu(); // the "⋯" menu of the node panel
  wake();
}
document.querySelectorAll("#tabs button").forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
if (COARSE.matches) document.addEventListener("gesturestart", (e) => e.preventDefault()); // iOS: a pinch does not zoom the page
// height and offset of the visible area (the iOS keyboard shrinks it) — for the search list in style.css
if (window.visualViewport) {
  const vv = visualViewport, root = document.documentElement;
  const f = () => { root.style.setProperty("--vvh", vv.height + "px"); root.style.setProperty("--vvtop", vv.offsetTop + "px"); };
  vv.addEventListener("resize", f); vv.addEventListener("scroll", f); f();
}

// one-off: header, interface, listeners, polls, the frame; data and scene — load (the same road as reload)
function init(brain) {
  const areas = load(brain);
  header(brain, areas);
  mark("os:", "ready1"); // header ends with counts — the end of os:ready; setupUI between counts and showView is not measured
  setupUI();
  applyOff(); // ?off= ; an empty set — nothing
  if (P) hooks();
  mark("os:", "labels0");
  showView();
  mark("os:", "labels1");
  fit();
  const v0 = new URLSearchParams(location.search).get("view");
  if (VIEWS.includes(v0)) setView(v0, 0);
  debugEntry();
  startActivity(reload);
  new ResizeObserver(() => { resize(); S.dirty = true; }).observe(stage);
  document.addEventListener("visibilitychange", wake);
  PHONE.addEventListener("change", wake);
  S.last = performance.now();
  S.raf = requestAnimationFrame(frame);
}

// map data and scene: nodes, links, area colors, layouts, scene objects in the current view.
// Returns the areas [name, count] in descending order
// p — prefix of the timing marks: "os:" at start, "os:re:" on reload
function load(brain, p = "os:") {
  mark(p, "index0");
  Object.assign(S, { byId: new Map(), nl: [], adj: [], color: new Map(), degNodes: [], degCum: [], root: -1 });
  LAYERS.splice(0, LAYERS.length, ...(brain.layers || [])); // ring order — the key order of brain.config.json
  PRIVATE.clear(); (brain.private || []).forEach((l) => PRIVATE.add(l));
  S.nodes = brain.nodes.map((n) => ({ ...n }));
  S.nodes.forEach((n, i) => { n.i = i; S.byId.set(n.id, n); S.nl.push([]); S.adj.push(new Set()); });
  S.links = brain.links.filter((l) => S.byId.has(l.s) && S.byId.has(l.t))
    .map((l) => ({ source: l.s, target: l.t, type: l.type }));

  const areas = d3.rollups(S.nodes, (v) => v.length, (n) => n.area).sort((a, b) => b[1] - a[1]);
  let ci = 0; // areas of structure-only layers — their own red, not counted in the indices
  const priv = new Set(S.nodes.filter((n) => PRIVATE.has(n.layer) && n.kind !== "area").map((n) => n.area));
  areas.forEach(([a]) => S.color.set(a, priv.has(a) ? C.PRIVATE_COLOR : C.PALETTE[Math.min(ci++, C.PALETTE.length - 1)]));
  S.nodes.forEach((n) => {
    n.r = nodeRadius(n, C);
    n.c = n.kind === "root" ? C.ACCENT : S.color.get(n.area);
    n.col = new THREE.Color(n.c); // sRGB -> linear: OutputPass converts back
  });
  mark(p, "flat0");
  // positions from the builder (scripts/layout_flat.mjs, the same flat.js) — no simulation; none, an old file or ?sim —
  // the heavy path: a d3 simulation until it cools, in the middle of the indexing — os:flat is nested in os:index
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  if (!SIM && brain.layout?.version === 1 && S.nodes.every((n) => num(n.x) && num(n.y) && num(n.z))) flatFromBrain();
  else layoutFlat();
  mark(p, "flat1");
  S.links.forEach((l, k) => {
    l.k = k; l.s = l.source.i; l.t = l.target.i; S.nl[l.s].push(l); S.nl[l.t].push(l);
    S.adj[l.s].add(l.t); S.adj[l.t].add(l.s);
    l.hidden = l.type === "parent" && (l.source.kind === "area" || l.target.kind === "area"); // not drawn in rings
  });
  // leaves: degree over all links (the builder's degree field does not count parent); the selected leaf — again in select
  const deg = new Uint32Array(S.nodes.length);
  for (const l of S.links) { deg[l.s]++; deg[l.t]++; }
  S.leaf = Uint8Array.from(S.nodes, (n, i) => (n.kind !== "area" && n.kind !== "root" && deg[i] <= 1 ? 1 : 0));
  S.reveal = -1;
  let acc = 0;
  S.nodes.forEach((n) => { if (n.kind === "root") S.root = n.i; else if (n.degree) { acc += n.degree; S.degNodes.push(n.i); S.degCum.push(acc); } });

  if (!nodePts) resize(); // first load — canvas size; after that ResizeObserver keeps it (resize with the old S.pos would miss)
  mark(p, "layout0"); // shortcut: resize above (first load) goes into os:index, not os:layout; if it becomes noticeable — a separate mark
  computeLayouts();
  mark(p, "layout1");
  S.pos = S.lay[S.view].pos.slice(); // on load — VIEWS[0] (links: S.flat)
  S.scl = S.lay[S.view].scl.slice();
  mark(p, "scene0");
  build();
  mark(p, "scene1");
  span(p, "index", "index0", "layout0"); span(p, "flat", "flat0", "flat1"); span(p, "layout", "layout0", "layout1"); span(p, "scene", "scene0", "scene1");
  return areas;
}

// a new map build on an open page (called by pulses.js): the same view and camera (untouched), selection,
// isolation — by id and name; hover, the arrow candidate, their history and the flight are reset; leaves — again,
// showing a leaf is reset (select shows the selected leaf again), leaves — as before.
// Header, interface and listeners — as before; counters and chip numbers — new. Returns the node count
function reload(brain) {
  const id = (i) => S.nodes[i].id;
  const selId = S.sel >= 0 ? id(S.sel) : null, iso = S.iso;
  navQuiet(); clearHistory(); setHover(-1);
  S.fly = null; S.sel = -1; S.pulses.length = 0; S.pulseFocus = -1;
  const areas = load(brain, "os:re:");
  counts(brain, areas);
  S.iso = null; // toggleIso again on the new map: the area or layer is gone — isolation is off
  toggleIso(iso && iso.key, iso && S.nodes.some((n) => n[iso.key] === iso.val) ? iso.val : null);
  $("tip").dataset.i = ""; // the node tip caches the node number
  mark("os:re:", "labels0");
  showView();
  mark("os:re:", "labels1");
  span("os:re:", "labels", "labels0", "labels1");
  const n = selId != null && S.byId.get(selId);
  if (n) select(n.i); else deselect(); // the bar — from the snapshot in barTick
  S.dirty = true;
  return S.nodes.length;
}

// header and area chips, once; SYNC and the DATA stamp — panels.js
function header(brain, areas) {
  $("st-core").classList.add("ok");
  const box = $("chips");
  box.append(chip("all areas", null, null));
  areas.forEach(([a]) => box.append(chip(a, a, S.color.get(a))));
  counts(brain, areas);
  chipScroll(box);
}

// chips in one row (desktop): the wheel and mouse drag scroll sideways, .start/.end — edge fades (style.css).
// Listeners are set once in header; reload does not rebuild the chips
function chipScroll(box) {
  const edges = () => {
    box.classList.toggle("start", box.scrollLeft > 0);
    box.classList.toggle("end", box.scrollLeft + box.clientWidth >= box.scrollWidth - 1);
  };
  box.addEventListener("scroll", edges);
  new ResizeObserver(edges).observe(box);
  box.addEventListener("wheel", (e) => {
    if (box.scrollWidth <= box.clientWidth) return;
    e.preventDefault(); box.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  }, { passive: false });
  let d = null, moved = false; // d — {x, left} from the mouse press; moved — moved more than 4 px, a chip click after it is swallowed
  box.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0) { d = { x: e.clientX, left: box.scrollLeft }; moved = false; } });
  addEventListener("pointermove", (e) => { // on window: the mouse may leave the row; no setPointerCapture — otherwise the click would miss the chip
    if (!d) return;
    if (Math.abs(e.clientX - d.x) > 4) moved = true;
    if (moved) box.scrollLeft = d.left - (e.clientX - d.x);
  });
  addEventListener("pointerup", () => { d = null; });
  addEventListener("pointercancel", () => { d = null; });
  box.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}

// counters (S.counts — the idle line of the bottom bar), the BRAIN stamp, chip numbers and colors (reload: the same chips, no new areas)
function counts(brain, areas) {
  setBrain(brain.built);
  const runs = S.nodes.filter((n) => n.kind === "run").length;
  const files = S.nodes.filter((n) => n.path && n.kind !== "run").length;
  S.counts = `${files} files · ${S.links.length} links · ${runs} runs`;
  countHidden(); // " · H hidden"
  const k = new Map(areas);
  document.querySelectorAll("#chips .chip").forEach((el) => {
    const a = el.dataset.area;
    el.querySelector("b").textContent = a ? k.get(a) || 0 : S.nodes.length;
    const dot = el.querySelector("i");
    if (dot && S.color.has(a)) dot.style.background = S.color.get(a);
  });
}

function chip(label, area, color) {
  const c = el("span", "chip");
  c.dataset.area = area || "";
  if (color) { const i = el("i"); i.style.background = color; c.append(i); }
  c.append(label + " ", el("b")); // the number — counts
  c.onclick = () => { toggleIso("area", area); closeAreas(); }; // on a phone a choice closes the areas sheet
  return c;
}

// test hooks of the probe scripts/probe_select.mjs (only with ?perf): actions use the same functions as a click,
// arrows and a chip tap; enter — a click on the current chip of the bar strip (.cur), like a finger tap
function hooks() {
  P.renderer = renderer; // renderer.info counters in P.snapshot and the on-screen indicator
  P.hud(() => S.off); // line 4 — switches
  const idx = (id) => { const n = S.byId.get(id); return n ? n.i : -1; };
  window.__os = {
    selectId: (id) => select(idx(id)), flyId: (id) => flyNode(idx(id)),
    candNext: () => cycle(1), candPrev: () => cycle(-1),
    enter: () => { const el = document.querySelector("#b-strip .b-link.cur"); if (el) el.click(); return !!el; },
    deselect, nodeIndex: idx, perf: P,
    // the screen point of a node (canvas px, as labels; null — hidden or behind the camera), simulation tick and
    // syncPositions counters, the selected node, the flight, the camera (position + target) — for the probe's tap / drag steps
    nodeXY: (id) => { const i = idx(id); if (i < 0 || out(S.nodes[i])) return null; const [x, y, z] = toScreen(i); return z <= 1 ? [x, y] : null; },
    get simTicks() { return S.simTicks; }, get syncN() { return S.syncN; },
    get sel() { return S.sel >= 0 ? S.nodes[S.sel].id : null; }, get fly() { return !!S.fly; },
    get cand() { return S.cand >= 0 ? S.nodes[S.cand].id : null; }, // id of the current candidate
    cam: () => [...camera.position.toArray(), ...(camera === ortho ? flatCtl : orbitCtl).target.toArray()],
  };
  // stall bisect: the module loads only with the flag and waits 2 s after os:ready itself
  if (new URLSearchParams(location.search).has("bisect")) import("./bisect.js").then((m) => m.bisect(applyOff));
}

// measurement switches: one-off actions by S.off — at start (after os:ready) and on every set change from the bisect;
// hot paths (bar, labels, pulses, hot, focus) ask S.off.has themselves. Transitions only: a removed switch restores
// the previous state, an empty set at start touches nothing
let offWas = new Set(), bloomWas = true;
function applyOff() {
  const ch = (k) => S.off.has(k) !== offWas.has(k);
  if (ch("bloom")) { // the same way as the #b-bloom button (render below)
    if (S.off.has("bloom")) { bloomWas = S.bloom; S.bloom = false; } else S.bloom = bloomWas;
    $("b-bloom").classList.toggle("on", S.bloom);
  }
  if (ch("labels") && S.off.has("labels")) { $("nlabels").hidden = true; $("tip").hidden = true; } // removed — the frame restores it (S.dirty below)
  if (ch("pulses") && S.off.has("pulses")) pulsePts.visible = false; // removed — pulses() shows them itself
  if (ch("hot")) { hotSeg.visible = !S.off.has("hot"); if (hotSeg.visible) updateHot(); }
  if (ch("damp")) flatCtl.enableDamping = orbitCtl.enableDamping = !S.off.has("damp");
  if (ch("snap")) document.body.classList.toggle("off-snap", S.off.has("snap"));
  offWas = new Set(S.off);
  S.dirty = true;
}

// ---------- frame ----------
// frame phases for the profiler: without ?perf ph returns the same function — frame order and work unchanged
const render = () => { if (S.bloom) composer.render(); else { bloomPass.enabled = false; composer.render(); bloomPass.enabled = true; } };
const F = { stepSim: ph("stepSim", stepSim), stepTrans: ph("stepTrans", stepTrans), stepFly: ph("stepFly", stepFly),
  pulses: ph("pulses", pulses), tintHot: ph("tintHot", tintHot), waves: ph("waves", waves), placeLabels: ph("placeLabels", placeLabels),
  render: ph("render", render), placeTip: ph("placeTip", placeTip), navTick: ph("navTick", navTick), barTick: ph("barTick", barTick) };
function frame(now) {
  if (document.hidden || offTab()) { S.raf = 0; return; } // a hidden tab or not "Graph" — pause, wake resumes
  S.raf = requestAnimationFrame(frame);
  if (P) P.frame(now);
  const dt = Math.min(50, now - S.last); S.last = now;
  F.stepSim();
  if (S.trans) F.stepTrans(now);
  if (S.fly && (!S.trans || S.trans.keep)) F.stepFly(now); // showing a leaf — a transition without the camera, the flight runs together with it
  const ctl = camera === ortho ? flatCtl : orbitCtl;
  if (ctl.enabled && ctl.update(dt / 1000)) S.dirty = true;
  if (camera === persp) {
    // depth and fog — by the radius of what is on screen now (orbit sphere, links cloud, middle of a transition)
    const d = persp.position.distanceTo(orbitCtl.target), r = nodePts.geometry.boundingSphere.radius;
    U.uCamDist.value = d; U.uR.value = r;
    if (scene.fog) { scene.fog.near = d - r * 0.6; scene.fog.far = d + r * 1.6; }
  }
  if (S.mouse && !S.trans && !S.drag) { hoverAt(S.mouse); S.mouse = null; } // while dragging — the grabbed node is highlighted
  if (S.motion) {
    S.time += dt / 1000; U.uTime.value = S.time;
    F.pulses(now);
  }
  // rainbow of the line to the candidate: only while it exists and the color is live; updateHot sets the static one
  if (hotSeg.visible && hotSeg.userData.hi.to > hotSeg.userData.hi.from && selLive()) F.tintHot(now);
  F.waves();
  if (S.dirty) F.placeLabels();
  if (S.motion || S.dirty || S.trans) {
    F.render();
    S.dirty = false;
  }
  F.placeTip();
  F.navTick();
  F.barTick(); // after navTick: a candidate reset on a selection change — in the same snapshot
  if (!framed) { // the first frame actually run (after the paused exit at the top)
    framed = true;
    mark("os:", "firstframe");
    span("os:", "fetch", "fetch0", "fetch1"); span("os:", "parse", "fetch1", "parse1");
    span("os:", "labels", "labels0", "labels1");
    performance.measure("os:ready", { start: 0, end: "os:ready1" });
    performance.measure("os:first-frame", { start: 0, end: "os:firstframe" });
    if (PERF) perfReport();
  }
}

export { reload };
