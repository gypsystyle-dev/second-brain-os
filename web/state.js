// Shared page state: S — one for all modules; out — a node outside the isolation.
import { RM, VIEWS } from "./config.js";

// localStorage: a private window or a ban — reads give null (the default), writes are silently skipped (memory until reload)
function stored(k) { try { return localStorage.getItem(k); } catch { return null; } }
function store(k, v) { try { localStorage.setItem(k, v); } catch { /* no memory */ } }

// ---------- state ----------
const S = {
  nodes: [], links: [], byId: new Map(), nl: [], degCum: [], degNodes: [], root: -1, color: new Map(),
  pos: null, scl: null, flat: null, planet: null, caps: [], R: 300, // positions and scale of the nodes: current, links, orbit (Float32Array); caps — planet continents
  lay: null, panels: undefined,                          // lay: view -> {pos, scl, meta}; panels: undefined — loading, null — none
  view: VIEWS[0], trans: null,                            // trans: see setView
  curve: 0, linkK: 1, iso: null, labels: [],             // chords (1 — circle), visibility of background links, isolation, view labels
  hover: -1, sel: -1, motion: !RM, bloom: true, dirty: true,
  time: 0, last: 0, raf: 0, pulses: [], pulseFocus: -1,
  active: new Map(), activeList: [], mouse: null, down: null, depthMix: 0, w: 1, h: 1,
  names: false, fly: null, adj: [],                      // names — labels of all nodes when zoomed in; fly — camera flight to a node
  ptrs: new Set(), lastTap: null,                        // fingers on the canvas (two — a pinch, not a tap); last tap [x, y, t]
  sim: null, drag: null,                                 // links simulation (lives after load); drag — {i, id} of the grabbed node
  // a press on a node in links before it moves: {i, m, touch, page, pid}; the mouse grabs after DRAG_SLOP, a finger never does
  press: null,
  simTicks: 0, syncN: 0,                                 // stepSim ticks and syncPositions calls since load (?perf hooks)
  file: null, fileText: null, raw: false,                // OPEN: node, text (null — none), RAW — raw text
  cand: -1,                                              // arrow candidate: a neighbor of the selected node, the line to it is in the selection color
  candList: [],                                          // order in which the links of the selected node are paged (owned by nav.js)
  // leaves: leaf — 1 for a node with one link or none (not an area, not the root), computed by gl.js load;
  // showLeaves — the leaves button / L key (localStorage), reveal — the selected leaf, shown while it is selected (sel.js select)
  leaf: new Uint8Array(0), showLeaves: stored("sbos-leaves") === "1", reveal: -1,
  // bottom bar counters: "N files · N links · N runs" (gl.js counts) and the nodes hidden by the leaves rule now (views.js countHidden)
  counts: "", hidden: 0,
  // the hint.say message — {text} (a new object per call); bar.js shows it as the #b-toast
  say: null,
  // measurement switches: ?off=a,b and the bisect (bisect.js) — bar, labels, bloom, pulses, hot, damp, focus, snap;
  // one-off actions — applyOff in gl.js, hot paths ask S.off.has(...) themselves; an empty set — behavior as before
  off: new Set((new URLSearchParams(location.search).get("off") || "").split(",").filter(Boolean)),
};

// a node outside the isolation (a layer/area label or a chip): dim, unlabeled, not selectable; a hidden leaf —
// the same: not clickable, not labeled, not an arrow candidate
const outIso = (n) => !!S.iso && n[S.iso.key] !== S.iso.val;
const out = (n) => outIso(n) || !visible(n.i);

// is a node on the graph or not — the only place of the leaves rule: layouts (for their view v), scene, labels,
// hit testing, arrows, pulses and the counter all ask it
const visible = (i, v = S.view) => !S.leaf[i] || S.showLeaves || i === S.reveal;

export { S, out, outIso, visible, stored, store };
