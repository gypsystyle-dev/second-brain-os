// Second Brain OS constants and small stateless helpers: block C is the only one, the rest has no state.

// ---------- constants ----------
const C = {
  // palette of areas and shapes (the 11 largest areas get their own color, the rest — gray)
  PALETTE: ["#5b8cff", "#f5c542", "#42d392", "#a67cff", "#ff6fae", "#b8e05a",
            "#45c7e6", "#ff8a5c", "#e07bf0", "#7fd1b9", "#d9a066", "#8a94a6"],
  ACCENT: "#9dff57", ACCENT_RGB: "157, 255, 87", BG: "#000000", // ACCENT_RGB — the same color for rgba()
  LABEL: "#aab2c0", LABEL_LAYER: "#c9ced8", // view labels (labels.js): plain and rings layer — as .nlabels span in index.html
  // selection color: a hue rainbow (hsl …, 95 %, 66 %) with period SEL_PERIOD_MS from page load — the same phase
  // as --sel in style.css (period 4s and #e8f55a there — keep them in sync); with reduced motion or motion off — SEL_STATIC
  SEL_PERIOD_MS: 4000, SEL_STATIC: "#e8f55a",
  // structure-only layers (brain.json "private"): red on top of the index colors, other areas keep their indices;
  // there is no red in the palette above
  PRIVATE_COLOR: "#ff5f56", PRIVATE_CLOSED: "Structure only — this file is not shown here. Open it on your computer.",
  // links forces; on load — until it cools, at most SIM_TICKS; after that it lives on: one tick per frame until it cools,
  // DRAG_ALPHA — alphaTarget while a node is dragged (as in the d3-drag examples)
  CHARGE: -28, CHARGE_MAX: 420, LINK_DIST: 26, LINK_DIST_PARENT: 18, CENTER: 0.045, COLLIDE_PAD: 1.2,
  ALPHA_DECAY: 0.035, SIM_TICKS: 300, DRAG_ALPHA: 0.3,
  // links in 3D: initial z spread — a share of the flat layout radius; cell of the repulsion grid (world units)
  Z_SPREAD: 0.5, GRID: 60,
  // radii (world units = CSS pixels at zoom 1); minimum dot diameter on screen, px
  R_MIN: 1.8, R_K: 0.55, R_MAX: 14, R_SMALL: 0.7, R_AREA: 7, MIN_PX: 1.4, HIT_PX: 5,
  NODE_SCALE: 0.5, // multiplier for the node radius in every view
  // node and link alphas (background link brightness in orbit — LINK_K.orbit)
  // thin links: WebGL draws lines 1 physical pixel wide, thinner is impossible — so they are more transparent instead
  A_NODE: 0.92, A_DIM: 0.15, LINK_ALPHA: 0.09, LINK_ALPHA_DIM: 0.025, LINK_ALPHA_HI: 0.5,
  // bloom: strength, radius, threshold (at 0.45 the dense rings of rings burned out to white)
  BLOOM: [0.75, 0.3, 0.6],
  // pulses: count, travel (ms), arc (share of link length), tail (points, step in u), head diameter (px), faster at the focus
  PULSES: 36, PULSE_MS: [1800, 3200], PULSE_ARC: 0.12, PULSE_TAIL: 6, PULSE_TAIL_STEP: 0.028, PULSE_PX: [3.2, 4.6],
  PULSE_FOCUS_K: 0.6, ACTIVE_PULSE_SHARE: 0.5,
  // breathing brightness: amplitude and period (s)
  BREATH: 0.06, BREATH_S: [6, 10],
  // agent pulse: /api/activity poll, freshness window (as the server), wave period (s), ring growth (px)
  ACTIVITY_POLL_MS: 5000, ACTIVE_WINDOW_S: 900, WAVE_S: 3.2, WAVE_PX: 28,
  // links <-> orbit transition: duration and the share after which (links->orbit) / before which (orbit->links) the camera moves
  TRANS_MS: 900, CAM_SPLIT: 0.35, FOV_FLAT: 1, ORBIT_FOV: 35,
  // orbit: sphere radius from the shorter side, view tilt (rad), auto-rotation, pause after a gesture, fit
  ORBIT_R: 0.42, ORBIT_TILT: 0.38, ORBIT_AUTO: 0.4, ORBIT_RESUME_MS: 3000, FIT: 0.8,
  // orbit planet (planet.js): land share (source of the node density), land at most landMax, gap between continents and
  // limits of a continent's angular radius (rad); the tree constants of a continent live in planet.js
  PLANET: { land: 0.18, landMax: 0.4, gap: 0.05, minCap: 0.10, maxCap: 1.1 },
  // ocean — a dark translucent sphere of radius r × S.R: dims the far side and the chords through the planet (scene.js)
  OCEAN: { color: 0x070b16, alpha: 0.78, r: 0.985 },
  // stars: count and radius of the far sphere (×R)
  STARS: 3000, STAR_R: 10, SKY_STARS: 900, SKY_DRIFT: [0.004, 0.0012], // SKY — sky of flat views: drift (share of screen per second), stars at different depths move at different speeds
  CLICK_SLOP: 4, DRAG_SLOP: 4, ZOOM_RANGE: [0.25, 14],
  // layouts rings · circle · areas, fit padding of flat views (px)
  RING_R0: 46, RING_MIN_GAP: 7, RING_TRACK: 7, RING_GAP: 24, RING_AREA_GAP: 2, RING_TRACKS_MAX: 6,
  RING_AREAS_GAP: 22, RING_AREAS_MIN_GAP: 15, RING_AREAS_S: 0.5,
  CIRCLE_R: 0.42, CIRCLE_MIN_GAP: 2.4, CIRCLE_AREA_GAP: 4,
  AREA_PAD: 0.8, AREA_SPACING: 22,
  FIT_PAD: 30,
  // circle chord — segments of a quadratic Bezier; guides (color, alpha); isolation — brightness of the rest
  CHORD_SEG: 14, GUIDE: "#6b7383", A_GUIDE: 0.18, A_ISO: 0.10,
  // background link brightness per view (× LINK_ALPHA): circle chords meet in bundles
  // at the rim 1 px wide and burned out to white with bloom, hence dimmer;
  // orbit — 0.06 (on the planet every link is a chord through the ocean: a hint of the graph, a node's links — hotSeg); links in 3D — 1
  LINK_K: { rings: 0.2, circle: 0.35, areas: 0.5, orbit: 0.06 },
  // camera flight (ms) and zoom (px per world unit), names threshold, search
  FLY_MS: 1100, FLY_ZOOM: 2.6, NAMES_ZOOM: 1.4, NAMES_MAX: 300, SEARCH_MAX: 20,
  // flight in 3D (links, orbit): the sphere "node + visible neighbors" fits the part of the canvas free of the bar
  // with padding FLY_PAD (× diameter); the visible frame height is at least FLY_MIN_K × view height (a node without neighbors is not zoomed in close)
  FLY_PAD: 1.25, FLY_MIN_K: 0.06,
  // candidate change: the camera frames the pair "selected + candidate" in PAIR_MS, padding PAIR_PAD px from the edge of the free
  // part of the canvas; in 3D the frame is at least PAIR_MIN_K × the neighborhood frame of the selected node (flat views — no closer than FLY_ZOOM)
  PAIR_MS: 800, PAIR_PAD: 40, PAIR_MIN_K: 0.5,
  LABEL_MAX: 26, // a node label on the graph is at most N characters + "…"
  LEAVES_MAX: 40, // names of hidden leaves in a neighbor's links row (bar), the rest — "+M more"
  // links row of the bar — end of scrolling without scrollend (iOS Safari < 26.2): N ms of quiet after scroll
  BAR_SCROLL_IDLE_MS: 120,
  // a node is selected: the links strip is lifted STRIP_LIFT px above the bottom of the canvas / the tab bar (= --strip-lift in style.css);
  // chip opacity by distance in chips from the central one: 0, 1, 2, 3 and further
  STRIP_LIFT: 32, STRIP_DEPTH: [1, 0.55, 0.22, 0],
  // no selection: view and counters (and the say message) — the #b-toast line under .bar stays TOAST_MS, fades in TOAST_FADE_MS
  TOAST_MS: 2000, TOAST_FADE_MS: 300,
  // phone: finger hit radius (px), finger movement still counted as a tap (px), double-tap window (ms),
  // swipe down by N px: on the bar — deselect, on the file viewer — close it
  HIT_PX_TOUCH: 22, TAP_SLOP: 10, DTAP_MS: 320, BAR_CLOSE_PX: 80,
  // columns (panels.js): re-read panels.json (ms), SYNC is green while panels.json is younger than N hours
  PANELS_REFRESH_MS: 60000, SYNC_HOURS: 1,
};
const VIEWS = ["links", "rings", "orbit", "areas", "circle"]; // keys 1–5; the page starts in VIEWS[0]
const DEEP = ["links", "orbit"]; // views in 3D: perspective camera, OrbitControls, depth and stars
// ring order of rings, inside out: brain.json "layers" (the key order of brain.config.json), filled in by gl.js load
const LAYERS = [];
const PRIVATE = new Set(); // structure-only layers (brain.json "private"): no OPEN, red
const WIN = typeof window !== "undefined"; // config.js is imported by node too (scripts/layout_flat.mjs) — there is no window there
const RM = WIN && matchMedia("(prefers-reduced-motion: reduce)").matches;
const SHAPE = { circle: 0, diamond: 1, ring: 2, square: 3, hex: 4, area: 5 };
const KIND_SHAPE = { root: "hex", area: "area", file: "circle", memory: "circle", journal: "circle",
                     skill: "diamond", routine: "ring", app: "square", run: "circle", task: "circle", dir: "square" };
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2); // easeInOutCubic
const easeOut = (u) => 1 - Math.pow(1 - u, 3); // easeOutCubic — taking over a flight in progress
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const rnd = ([a, b]) => a + Math.random() * (b - a);
const $ = (id) => document.getElementById(id);
const PHONE = WIN ? matchMedia("(max-width: 900px)") : null, COARSE = WIN ? matchMedia("(pointer: coarse)") : null; // as @media in style.css

// Over plain http via Tailscale (phone) there is no navigator.clipboard — copy through a hidden field and execCommand
// (COPY in the bar and in the file viewer)
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  const ta = document.createElement("textarea");
  ta.value = t; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(ta); ta.focus(); ta.setSelectionRange(0, t.length);
  const ok = document.execCommand("copy"); ta.remove();
  return ok ? Promise.resolve() : Promise.reject();
}
// button text for 0.9 s ("COPIED", "NO ACCESS")
function flash(btn, text) {
  const old = btn.textContent; btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 900);
}
// element: tag, class (empty — no class), text (null — no text)
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
// JSON without cache: a non-2xx answer — required ? error "url status" : null; a network failure rejects. parse(text) parses
// (gl.js puts start-up timing marks between arrival and parsing)
function fetchJSON(url, { required = false, parse = JSON.parse } = {}) {
  return fetch(url, { cache: "no-store" }).then((r) => {
    if (r.ok) return r.text().then(parse);
    if (required) throw new Error(url + " " + r.status);
    return null;
  });
}

export { C, VIEWS, DEEP, LAYERS, PRIVATE, RM, SHAPE, KIND_SHAPE, ease, easeOut, clamp01, rnd, $, PHONE, COARSE, copyText, flash, el, fetchJSON };
