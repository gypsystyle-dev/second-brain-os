// Guides and view labels (HTML over the canvas), node labels and names, isolation by a label/chip, the node tip.
import { C, LAYERS, PRIVATE, $, el } from "./config.js";
import { S, out, outIso } from "./state.js";
import { THREE, canvas, ortho, persp, camera, U, nodePts, linkSeg, guides, geo, SEGV, worldPx, screenPx, toScreen, selPhase } from "./scene.js";

const lblBox = $("labels");

// node name: the first alias of the header, else the file name; namesakes (SKILL.md, README.md, index.md, AGENTS.md…) —
// with the folder: brief/SKILL.md; namesakes are counted by label after the alias is applied
let dup = null, dupOf = null; // namesake count — for this map (again after reload)
const own = (n) => n.alias || n.label || n.id;
function dname(n) {
  const t = own(n);
  if (dupOf !== S.nodes) { dup = new Map(); dupOf = S.nodes; for (const m of S.nodes) { const k = own(m); dup.set(k, (dup.get(k) || 0) + 1); } }
  const p = n.id.split("/");
  return (dup.get(t) > 1 || /^(SKILL|README|index)\.md$/.test(t)) && p.length > 1 ? p[p.length - 2] + "/" + t : t;
}
// label on the graph: at most C.LABEL_MAX characters + "…"; the bottom bar and the search — in full
const cut = (t) => (t.length > C.LABEL_MAX ? t.slice(0, C.LABEL_MAX) + "…" : t);
// name on the graph: no folder; SKILL.md, README.md, index.md without an alias — "folder/name", otherwise dozens look the same
function gname(n) {
  const t = own(n), p = n.id.split("/");
  return !n.alias && /^(SKILL|README|index)\.md$/.test(t) && p.length > 1 ? p[p.length - 2] + "/" + t : t;
}

// ---------- guides and view labels ----------
// color with alpha a over the dark background: additive blending, brightness computed in sRGB
const dimColor = (hex, a) => new THREE.Color(hex).convertLinearToSRGB().multiplyScalar(a).convertSRGBToLinear();
// guide material — one per color and alpha for the life of the page: showView rebuilds only the geometry
const guideMats = new Map();
function guideMat(hex, a) {
  const k = hex + "|" + a;
  if (!guideMats.has(k)) guideMats.set(k, new THREE.LineBasicMaterial({ color: dimColor(hex, a), transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, fog: false }));
  return guideMats.get(k);
}
function ring(r, x, y, hex, a) {
  const n = Math.max(96, Math.min(720, Math.round(r))), p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; p[i * 3] = x + r * Math.cos(t); p[i * 3 + 1] = y + r * Math.sin(t); }
  return new THREE.LineLoop(geo({ position: [p, 3] }), guideMat(hex, a));
}

// label: world point (x, y — already y up), screen offset (dx, dy), alignment; hit — isolation on click
const lbl = (text, x, y, o = {}) => ({ text, x, y, dx: 0, dy: 0, align: "center", color: C.LABEL, ...o });

// guides and labels of the current view — from its meta (layout coordinates: y down, hence the minus)
function showView() {
  guides.children.forEach((o) => o.geometry.dispose()); // materials are shared (guideMat)
  guides.clear();
  const v = S.view, m = S.lay[v] && S.lay[v].meta, L = [];
  if (v === "rings") {
    m.rings.forEach((r) => guides.add(ring(r.r1 + C.RING_GAP / 2, 0, 0, C.GUIDE, C.A_GUIDE)));
    if (m.areaR) guides.add(ring(m.areaR, 0, 0, C.GUIDE, C.A_GUIDE * 1.6));
    // a layer — at the top of its ring, with a backing so the guide does not cross the letters; color — palette by layer index
    m.rings.forEach((r) => {
      const rl = r.r1 + C.RING_GAP / 2;
      const li = LAYERS.indexOf(r.layer), col = PRIVATE.has(r.layer) ? C.PRIVATE_COLOR : C.PALETTE[li % C.PALETTE.length];
      L.push(lbl(r.layer.toUpperCase(), 0, rl, { cls: "b bg", color: col, hit: { key: "layer", val: r.layer }, force: true,
        hide: (w, k) => rl * k < 12 || w > rl * k * Math.PI }));
    });
    // areas — at the dot on the inner side of the ring of areas (outside — the first ring after the first layer)
    const ra = m.areaR - C.R_AREA * C.RING_AREAS_S;
    m.areas.forEach((p) => {
      const c = Math.cos(p.a), s = Math.sin(p.a);
      L.push(lbl(p.area.toUpperCase(), ra * c, -ra * s, { dx: -5 * c, dy: -5 * s, align: Math.abs(c) < 0.3 ? "center" : c > 0 ? "right" : "left",
        color: S.color.get(p.area), hit: { key: "area", val: p.area }, hide: (w, k) => ra * k - 5 < 30 }));
    });
  } else if (v === "circle") {
    guides.add(ring(m.R, 0, 0, C.GUIDE, C.A_GUIDE));
    [...m.sectors].sort((a, b) => b.n - a.n).forEach((s) => {
      const c = Math.cos(s.a), sn = Math.sin(s.a);
      L.push(lbl(s.area.toUpperCase(), m.R * c, -m.R * sn, { dx: 10 * c, dy: 10 * sn, align: c >= 0 ? "left" : "right", cls: "b",
        color: S.color.get(s.area), hit: { key: "area", val: s.area } }));
    });
  } else if (v === "areas") {
    m.clusters.forEach((c) => guides.add(ring(c.r, c.x, -c.y, S.color.get(c.area), C.A_GUIDE)));
    [...m.clusters].sort((a, b) => b.r - a.r).forEach((c) => {
      L.push(lbl(c.area.toUpperCase(), c.x, -(c.y - c.r), { dy: -9, cls: "b", color: S.color.get(c.area), hit: { key: "area", val: c.area } }));
    });
  }
  guides.children.forEach((o) => { o.renderOrder = 1; o.frustumCulled = false; });
  guides.visible = !S.trans;
  // labels — HTML over the canvas (≤ 60 elements), positions — in placeLabels by the camera
  lblBox.textContent = ""; lblBox.hidden = false; // width is measured only on a shown block
  for (const x of L) {
    const e = el("span", x.cls, x.text);
    e.style.visibility = "hidden";
    if (x.hit) { e.classList.add("hit"); e.onclick = () => toggleIso(x.hit.key, x.hit.val); e.addEventListener("wheel", fwdWheel, { passive: false }); }
    lblBox.append(e); x.el = e;
  }
  L.forEach((x) => { x.w = x.el.offsetWidth; });
  S.labels = L;
  lblBox.hidden = !L.length;
  S.dirty = true;
}

// the wheel over a label goes to the canvas (zoom to cursor must not get stuck on labels)
function fwdWheel(e) { e.preventDefault(); canvas.dispatchEvent(new WheelEvent("wheel", e)); }

const overlaps = (placed, b) => placed.some((p) => b[0] < p[0] + p[2] && p[0] < b[0] + b[2] && b[1] < p[1] + p[3] && p[1] < b[1] + b[3]);
const _L = new THREE.Vector3();
// projecting labels to the screen when the camera changes; overlapping ones are skipped in order (order = priority)
function placeLabels() {
  if (S.off.has("labels")) return; // measurement switch: applyOff hid #nlabels and #tip, not a single write per frame
  const placed = [];
  placeViewLabels(placed);
  placeNodeLabels(placed);
}

function placeViewLabels(placed) {
  if (S.trans || camera !== ortho || !S.labels.length) { lblBox.hidden = true; return; }
  lblBox.hidden = false;
  const k = ortho.zoom;
  for (const x of S.labels) {
    const [px, py] = screenPx(_L.set(x.x, x.y, 0)), sx = px + x.dx, sy = py + x.dy, w = x.w;
    const bx = x.align === "center" ? sx - w / 2 : x.align === "right" ? sx - w : sx;
    const box = [bx - 3, sy - 7, w + 6, 14];
    let ok = !(x.hide && x.hide(w, k)) && sx > -50 && sy > -20 && sx < S.w + 50 && sy < S.h + 20;
    if (ok && !x.force && overlaps(placed, box)) ok = false;
    if (ok) placed.push(box);
    x.el.style.visibility = ok ? "" : "hidden";
    if (!ok) continue;
    x.el.style.transform = `translate(${Math.round(bx)}px, ${Math.round(sy - 7)}px)`;
    // the label of an isolated area or layer — in the accent (isolation is a filter, not a selection)
    x.el.style.color = x.hit && S.iso && S.iso.key === x.hit.key && S.iso.val === x.hit.val ? C.ACCENT : x.color;
  }
}

// node labels: areas and the root always (except views where areas are labeled by the view), neighbors of the hovered
// or selected node, names — all at zoom ≥ NAMES_ZOOM; only those on screen, at most NAMES_MAX, priority — areas
// and the root, then degree; overlapping ones are skipped; the hovered/selected node itself — the #tip. The arrow candidate S.cand
// has its own label, class cand (selection color --sel, ring; above the rest): always drawn and first, the others avoid it
const nlBox = $("nlabels"), nlPool = [], mctx = document.createElement("canvas").getContext("2d");
mctx.font = "10px ui-monospace, Menlo, monospace";
function placeNodeLabels(placed) {
  nlBox.classList.toggle("arrows", S.cand >= 0); // paging with arrows: the other labels fade, the transition is in CSS
  if (S.trans || !nodePts) { nlBox.hidden = true; return; }
  const wp = worldPx(), k = 1 / wp, f = S.hover >= 0 ? S.hover : S.sel;
  const focus = f >= 0 ? S.adj[f] : null;
  // names without a zoom threshold: the world scale differs per view (in rings/orbit 1.4 is hardly reachable); the overlap check prevents a mess
  const deepLinks = S.view === "links" && camera === persp;
  // the planet: the far hemisphere (from the center, away from the camera) has no labels, the root always does; during a
  // transition there are no labels (above)
  const nearOnly = S.view === "orbit";
  const named = S.names, areaLabeled = S.view === "circle" || S.view === "areas" || S.view === "rings";
  let used = 0;
  const c = S.cand;
  if (c >= 0 && c !== f) { // the candidate itself is hovered — #tip labels it (with the ring, placeTip)
    const [sx, sy, z] = toScreen(c);
    if (z <= 1) {
      const n = S.nodes[c], text = cut(dname(n));
      if (n.lw == null || n.lt !== text) { n.lw = mctx.measureText(text).width; n.lt = text; }
      const x = sx + 10; // as #tip: the ::before ring 18 px left of the label start — around the node point
      placed.push([x - 2, sy - 6, n.lw + 4, 12]);
      used = nodeLabel(used, text, "cand ring", x, sy);
    }
  }
  const cand = [];
  for (const n of S.nodes) {
    const big = n.kind === "area" || n.kind === "root";
    const near = focus && focus.has(n.i) && (k >= C.NAMES_ZOOM * 0.6 || focus.size < 40);
    if (n.i === f || n.i === c || !(big || near || named)) continue;
    if (n.kind === "area" && areaLabeled) continue;
    if (out(n) || (focus && !focus.has(n.i))) continue; // dimmed nodes are not labeled
    _L.fromArray(S.pos, n.i * 3);
    // links in 3D: the far half of the cloud has no labels, otherwise they lie over the near nodes
    if (deepLinks && _L.distanceTo(persp.position) > U.uCamDist.value) continue;
    if (nearOnly && n.kind !== "root" && _L.dot(persp.position) < 0) continue; // sign of dot(normalize(p), camDir) — no normalizing needed
    const [sx, sy, z] = screenPx(_L);
    if (z > 1) continue;
    if (sx < -50 || sy < -20 || sx > S.w + 50 || sy > S.h + 20) continue;
    cand.push([n, sx, sy, big]);
  }
  cand.sort((a, b) => b[3] - a[3] || (b[0].degree || 0) - (a[0].degree || 0));
  for (const [n, sx, sy, big] of cand) {
    if (used >= C.NAMES_MAX) break;
    const text = n.kind === "area" ? n.area.toUpperCase() : cut(gname(n));
    if (n.lw == null || n.lt !== text) { n.lw = mctx.measureText(text).width; n.lt = text; }
    const x = sx + n.r * S.scl[n.i] * k + 4, box = [x - 2, sy - 6, n.lw + 4, 12];
    if (overlaps(placed, box)) continue;
    placed.push(box);
    used = nodeLabel(used, text, big ? "big" : "", x, sy);
  }
  for (let j = used; j < nlPool.length; j++) nlPool[j].hidden = true;
  nlBox.hidden = !used;
}

// span number used of the #nlabels pool: text, class, left edge of the label x (no offset), vertical middle sy -> the next number
function nodeLabel(used, text, cls, x, sy) {
  let e = nlPool[used];
  if (!e) { e = el("span"); nlBox.append(e); nlPool.push(e); }
  if (e.textContent !== text) e.textContent = text;
  if (e.className !== cls) { if (cls.startsWith("cand")) selPhase(e); e.className = cls; } // became the candidate label — rainbow phase locked to selColor
  e.style.transform = `translate(${Math.round(x - 2)}px, ${Math.round(sy - 6)}px)`;
  e.hidden = false;
  return used + 1;
}

// ---------- isolation by a layer or area label and by an area chip: the rest dims to A_ISO, a second click removes it ----------
function toggleIso(key, val) {
  const same = S.iso && S.iso.key === key && S.iso.val === val;
  S.iso = val == null || same ? null : { key, val };
  // chips: the chosen one is outlined, the other areas are dimmed
  const area = S.iso && S.iso.key === "area" ? S.iso.val : null;
  document.querySelectorAll(".chip").forEach((el) => {
    const a = el.dataset.area;
    el.classList.toggle("on", !!area && a === area);
    el.classList.toggle("dim", !!area && a !== area && a !== "");
  });
  document.querySelector(".chip.on")?.scrollIntoView({ inline: "nearest", block: "nearest" }); // chips are in one row
  const ni = nodePts.geometry.attributes.iso, li = linkSeg.geometry.attributes.iso;
  S.nodes.forEach((n, i) => { ni.array[i] = outIso(n) ? 0 : 1; }); // isolation only: hidden leaves are dimmed by scale 0
  for (const l of S.links) li.array.fill(outIso(S.nodes[l.s]) && outIso(S.nodes[l.t]) ? 0 : 1, l.k * SEGV, (l.k + 1) * SEGV);
  ni.needsUpdate = li.needsUpdate = true;
  U.uIso.value = S.iso ? 1 : 0;
  S.pulses.length = 0;
  S.dirty = true;
}

// the tip at the hovered/selected node — every frame; text, color and transform are written only when changed (writing the
// same style at rest with a selected node caused a style recalculation per frame)
let tipTr = "";
function placeTip() {
  if (S.off.has("labels")) return; // as placeLabels
  const tip = $("tip"), f = S.hover >= 0 ? S.hover : S.sel;
  if (f < 0 || S.trans) { tip.hidden = true; tip.classList.remove("ring"); return; }
  const n = S.nodes[f], [x, y] = toScreen(f);
  const key = f + S.view;
  if (tip.dataset.i !== key) {
    tip.textContent = own(n); // the tip — the full name, not truncated
    tip.append(el("i", "", n.kind)); tip.dataset.i = key; tip.style.color = n.c;
  }
  // offset 10 px and vertical middle — as .tip used to be (index.html); to 0.001 px: a damped camera moves the point
  // by ~1e-11 px per frame — without rounding the string would change every frame
  const tr = `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px) translate(10px, -50%)`;
  if (tr !== tipTr) { tip.style.transform = tipTr = tr; }
  tip.classList.toggle("ring", f === S.cand); // the arrow candidate is hovered — a ring on the tip (its cand label is not drawn)
  tip.hidden = false;
}

export { lblBox, dname, showView, placeLabels, toggleIso, placeTip };
