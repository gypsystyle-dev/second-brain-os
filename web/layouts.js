// Layouts of the five views (links — a live 3D simulation; orbit — a planet; rings · circle · areas) and
// dragging a node in links. d3 is global, from vendor/d3.min.js.
import { C, LAYERS } from "./config.js";
import { flatLayout, sim3, tick3 } from "./flat.js";
import { S, visible } from "./state.js";
import { planetLayout } from "./planet.js";
import { THREE, canvas, camera, flatCtl, orbitCtl, U, ocean, syncPositions, useCamera, setHover } from "./scene.js";

// ---------- layouts ----------
// links: a cloud in 3D — flatLayout from flat.js (the same code computes the positions in the builder); after that
// it lives on — one tick per frame. flatFromBrain — positions already in brain.json: the simulation stands still until a drag
function layoutFlat() {
  S.sim = flatLayout(S.nodes, S.links, C, d3).sim;
  S.flat = new Float32Array(S.nodes.length * 3);
  simToFlat();
}
function flatFromBrain() {
  S.nodes.forEach((n, i) => { n.index = i; n.vx = n.vy = n.vz = 0; }); // index — as d3 sets it, collide uses it
  for (const l of S.links) { l.source = S.byId.get(l.source); l.target = S.byId.get(l.target); } // as d3.forceLink
  S.sim = sim3(S.links, C, 0); // alpha below alphaMin: stepSim stands still until a node is grabbed
  S.flat = new Float32Array(S.nodes.length * 3);
  simToFlat();
}
function simToFlat() { S.nodes.forEach((n, i) => { S.flat[i * 3] = n.x; S.flat[i * 3 + 1] = n.y; S.flat[i * 3 + 2] = n.z; }); }

// a tick of the live links simulation: positions -> S.flat (the target of the links view, also of a transition in progress); in links
// without a transition — straight into the node, link, label and pulse buffers. Cooled down and no node held — no ticks
function stepSim() {
  const sim = S.sim;
  if (!sim || (sim.alpha < sim.alphaMin && !S.drag)) return;
  S.simTicks++; // counter for the probe
  tick3(sim, S.nodes, C);
  simToFlat();
  if (pinL) pin(S.flat, pinL); // the shown leaf — next to its parent, not at its own simulation point
  if (S.view === "links" && !S.trans) { S.pos.set(S.flat); syncPositions(); }
  S.dirty = true;
}

// dragging a node in links: grab — the node on a plane parallel to the screen and through
// it, fx/fy/fz under the cursor, the graph warmed up; camera rotation is off while held (OrbitControls start/end events
// — auto-rotation pauses and resumes after ORBIT_RESUME_MS); drop — the node is free, the graph cools down
const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _hit = new THREE.Vector3();
function grab(i, id, m, touch) {
  const n = S.nodes[i];
  S.drag = { i, id, touch, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), new THREE.Vector3(n.x, n.y, n.z)) };
  S.fly = null;
  flatCtl.enabled = orbitCtl.enabled = false; // a grabbed node does not move the camera
  orbitCtl.dispatchEvent({ type: "start" });
  dragTo(m);
  S.sim.alphaTarget = C.DRAG_ALPHA;
  canvas.classList.add("drag");
  setHover(i);
}
function dragTo([x, y]) {
  const n = S.nodes[S.drag.i];
  _ndc.set(x / S.w * 2 - 1, -(y / S.h) * 2 + 1);
  _ray.setFromCamera(_ndc, camera);
  if (_ray.ray.intersectPlane(S.drag.plane, _hit)) { n.fx = _hit.x; n.fy = _hit.y; n.fz = _hit.z; }
}
function drop() {
  if (!S.drag) return;
  const n = S.nodes[S.drag.i], touch = S.drag.touch;
  n.fx = n.fy = n.fz = null;
  S.sim.alphaTarget = 0;
  S.drag = null;
  canvas.classList.remove("drag");
  useCamera(camera); // camera gestures follow the view camera again
  orbitCtl.dispatchEvent({ type: "end" });
  if (touch) setHover(-1); // the finger is gone — highlight off (the mouse — by hover)
}

// orbit: a planet on a sphere of radius S.R — continents by area, planetLayout (planet.js); the root in the center; nodes — the
// visible ones. Province sub — the path segment right after the area folder (id is the path relative to root; shorter than three
// segments — ""); nodes without a path (areas, task cards) — "". S.caps — continent caps (debugging, probe)
function layoutPlanet(nodes) {
  S.R = Math.min(S.w, S.h) * C.ORBIT_R;
  const items = nodes.map((n) => {
    const seg = n.path ? n.id.split("/") : [];
    return { id: n.id, area: n.area, sub: seg.length < 3 ? "" : seg[1], root: n.kind === "root", isArea: n.kind === "area" };
  });
  // continent links between visible nodes, with the type: inside an area — the tree (weight by type), between areas — coasts
  const vis = new Set(nodes.map((n) => n.i));
  const links = S.links.filter((l) => vis.has(l.s) && vis.has(l.t)).map((l) => [S.nodes[l.s].id, S.nodes[l.t].id, l.type]);
  const { pos, caps } = planetLayout(items, links, { R: S.R, ...C.PLANET });
  S.planet = new Float32Array(S.nodes.length * 3);
  for (const [id, p] of pos) S.planet.set(p, S.byId.get(id).i * 3);
  S.caps = caps;
  U.uR.value = S.R;
  ocean.scale.setScalar(S.R * C.OCEAN.r); // the ocean — a little smaller than the sphere
}

// layout<Name>(nodes, w, h) -> Map(id -> {x, y[, s]}) in canvas coordinates
// (y down), extras in map.meta; into the scene via computeLayouts (y up, z = 0)
const byAreaId = (a, b) => (a.area < b.area ? -1 : a.area > b.area ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sorted = (nodes) => nodes.filter((n) => n.kind !== "root").sort(byAreaId);
const withRoot = (nodes, pos, p = { x: 0, y: 0 }) => { nodes.forEach((n) => n.kind === "root" && pos.set(n.id, p)); return pos; };

function layoutRings(nodes) {
  const pos = new Map(), rings = [];
  let r0 = C.RING_R0, rA = 0;
  for (const layer of LAYERS) {
    const ns = sorted(nodes).filter((n) => n.layer === layer && n.kind !== "area");
    if (!ns.length) continue;
    // the first layer — exactly one track around the root, no gaps between areas
    const groups = layer === LAYERS[0] ? [["", ns]] : d3.groups(ns, (n) => n.area);
    const gap = layer === LAYERS[0] ? 0 : C.RING_AREA_GAP;
    // as many tracks per ring as needed for the arc step on the inner track to be at least RING_MIN_GAP
    // if it does not fit even in RING_TRACKS_MAX tracks — the ring moves outward
    let T = 1, slots;
    for (;; T++) {
      slots = d3.sum(groups, ([, g]) => Math.ceil(g.length / T)) + gap * groups.length;
      if (2 * Math.PI * r0 / slots >= C.RING_MIN_GAP) break;
      if (T >= C.RING_TRACKS_MAX) { r0 = slots * C.RING_MIN_GAP / (2 * Math.PI); break; }
    }
    const da = 2 * Math.PI / slots;
    let s = gap / 2;
    for (const [, g] of groups) {
      g.forEach((n, i) => {
        const a = -Math.PI / 2 + (s + Math.floor(i / T) + 0.5) * da, r = r0 + (i % T) * C.RING_TRACK;
        pos.set(n.id, { x: r * Math.cos(a), y: r * Math.sin(a) });
      });
      s += Math.ceil(g.length / T) + gap;
    }
    const r1 = r0 + (T - 1) * C.RING_TRACK;
    rings.push({ layer, r0, r1, n: ns.length });
    r0 = r1 + C.RING_GAP;
    if (layer === LAYERS[0]) r0 = r1 + 2 * C.RING_AREAS_GAP; // room for the ring of areas
  }
  // a thin ring of areas — right inside the first ring after the first layer (it may have moved outward)
  const first = rings.find((r) => r.layer !== LAYERS[0]);
  rA = first ? first.r0 - C.RING_AREAS_GAP : r0;
  // areas: angle — the center of their nodes on the outer rings (circular mean), then spread to the minimum step
  const areas = nodes.filter((n) => n.kind === "area").map((n) => {
    let sx = 0, sy = 0;
    for (const m of nodes) {
      if (m.area !== n.area || m.kind === "area" || m.layer === LAYERS[0]) continue;
      const p = pos.get(m.id); if (p) { sx += p.x; sy += p.y; }
    }
    return { n, area: n.area, a: sx || sy ? Math.atan2(sy, sx) : -Math.PI / 2 };
  }).sort((p, q) => p.a - q.a || (p.area < q.area ? -1 : 1));
  const g = rA ? C.RING_AREAS_MIN_GAP / rA : 0, k = areas.length;
  for (let it = 0; it < 60 && k > 1 && g * k < 2 * Math.PI; it++) {
    for (let i = 0; i < k; i++) {
      const p = areas[i], q = areas[(i + 1) % k];
      let d = q.a - p.a; if (i === k - 1) d += 2 * Math.PI;
      if (d < g) { p.a -= (g - d) / 2; q.a += (g - d) / 2; }
    }
  }
  areas.forEach((p) => pos.set(p.n.id, { x: rA * Math.cos(p.a), y: rA * Math.sin(p.a), s: C.RING_AREAS_S }));
  const R = r0 + 4;
  pos.meta = { rings, areaR: rA, areas, bounds: [-R, -R, R, R] };
  return withRoot(nodes, pos);
}

function layoutCircle(nodes, w, h) {
  const pos = new Map(), ns = sorted(nodes), groups = d3.groups(ns, (n) => n.area);
  const slots = ns.length + C.CIRCLE_AREA_GAP * groups.length;
  const R = Math.max(Math.min(w, h) * C.CIRCLE_R, slots * C.CIRCLE_MIN_GAP / (2 * Math.PI));
  const da = 2 * Math.PI / slots, sectors = [];
  let s = C.CIRCLE_AREA_GAP / 2;
  for (const [area, g] of groups) {
    g.forEach((n, i) => { const a = -Math.PI / 2 + (s + i + 0.5) * da; pos.set(n.id, { x: R * Math.cos(a), y: R * Math.sin(a) }); });
    sectors.push({ area, n: g.length, a: -Math.PI / 2 + (s + g.length / 2) * da });
    s += g.length + C.CIRCLE_AREA_GAP;
  }
  const B = R * 1.25;
  pos.meta = { R, sectors, bounds: [-B, -B, B, B] };
  return withRoot(nodes, pos);
}

function layoutAreas(nodes) {
  const pos = new Map(), groups = d3.groups(sorted(nodes), (n) => n.area);
  // area cluster: d3.packSiblings of circles of node radius, an enclosing circle around
  const cl = groups.map(([area, g]) => {
    const cs = g.map((n) => ({ id: n.id, r: n.r + C.AREA_PAD }));
    d3.packSiblings(cs);
    const e = d3.packEnclose(cs);
    return { area, cs, ex: e.x, ey: e.y, r: e.r + C.AREA_PAD };
  });
  // centers on a circle around the root, arc share ~ cluster diameter
  const total = d3.sum(cl, (c) => 2 * c.r + C.AREA_SPACING);
  const R = Math.max(1.15 * total / (2 * Math.PI), d3.max(cl, (c) => c.r) + C.AREA_SPACING * 2);
  let acc = 0;
  const clusters = cl.map((c) => {
    const a = -Math.PI / 2 + 2 * Math.PI * (acc + c.r + C.AREA_SPACING / 2) / total;
    acc += 2 * c.r + C.AREA_SPACING;
    const x = R * Math.cos(a), y = R * Math.sin(a);
    c.cs.forEach((k) => pos.set(k.id, { x: x + k.x - c.ex, y: y + k.y - c.ey }));
    return { area: c.area, x, y, r: c.r };
  });
  const [x0, x1] = d3.extent(clusters.flatMap((c) => [c.x - c.r, c.x + c.r]));
  const [y0, y1] = d3.extent(clusters.flatMap((c) => [c.y - c.r - 16, c.y + c.r]));
  pos.meta = { clusters, bounds: [x0, y0, x1, y1] };
  return withRoot(nodes, pos);
}

const LAYOUT = { rings: layoutRings, circle: layoutCircle, areas: layoutAreas };

// all layouts into scene buffers (y up); circle and orbit depend on the canvas size — recomputed in resize
// and when the leaves rule changes (views.relayout). Layouts get only the nodes visible in their view (visible(i, v)),
// except the shown leaf S.reveal: it takes no place in the layout (the others do not move) and stands next to its parent (pin).
// A hidden node sits at its parent's point via the parent link (none — at its area node, none either — the center), scale 0: when it
// appears it emerges from the parent. links — the live simulation over all nodes
// shortcut: in links hidden nodes stay in the simulation (at their point near a neighbor, scale 0) — the cloud is the same as with leaves; if
// that gets in the way — rebuild the simulation over the visible nodes on every rule change
let pinL = null; // the shown leaf in links: {R, j, d} — placed next to its parent on every simulation tick (stepSim)
function computeLayouts() {
  const N = S.nodes.length, R = S.reveal, ns = (v) => S.nodes.filter((n) => visible(n.i, v) && n.i !== R);
  // where to hide: the other end of the parent link ("file -> area" for files, "folder -> file" for the private tree),
  // else the node of its own area
  const area = new Map(S.nodes.filter((n) => n.kind === "area").map((n) => [n.area, n.i]));
  const up = S.nodes.map((n) => {
    const l = S.nl[n.i].find((l) => l.type === "parent");
    return l ? (l.s === n.i ? l.t : l.s) : area.get(n.area) ?? n.i;
  });
  // the nearest visible ancestor up the chain (-1 — none)
  const anchor = (i, v) => {
    let j = up[i];
    for (let k = 0; k < 8 && j !== i && !visible(j, v); k++) j = up[j];
    return j !== i && visible(j, v) && j !== R ? j : -1;
  };
  // hidden: scale 0, position of the ancestor (a node without visible ancestors — at the origin)
  const hide = (v, pos, scl) => S.nodes.forEach((n, i) => {
    if (visible(i, v)) return;
    const j = anchor(i, v);
    scl[i] = 0;
    if (pos !== S.flat) for (let a = 0; a < 3; a++) pos[i * 3 + a] = j >= 0 ? pos[j * 3 + a] : 0;
  });
  // the shown leaf — next to its parent: parent's scale, offset — both radii + half a ring track (RING_TRACK / 2)
  const place = (v, pos, scl) => {
    if (R < 0) return null;
    const j = anchor(R, v), P = { R, j, d: (j >= 0 ? S.nodes[j].r * scl[j] : 0) + S.nodes[R].r + C.RING_TRACK / 2 };
    scl[R] = j >= 0 && scl[j] > 0 ? scl[j] : 1;
    pin(pos, P);
    return P;
  };
  layoutPlanet(ns("orbit"));
  pinL = null;
  const ones = (v, pos) => { const scl = new Float32Array(N).fill(1); hide(v, pos, scl); const P = place(v, pos, scl); if (v === "links") pinL = P; return scl; };
  S.lay = { links: { pos: S.flat, scl: ones("links", S.flat) }, orbit: { pos: S.planet, scl: ones("orbit", S.planet) } };
  for (const [v, f] of Object.entries(LAYOUT)) {
    const map = f(ns(v), S.w, S.h), pos = new Float32Array(N * 3), scl = new Float32Array(N).fill(1);
    S.nodes.forEach((n, i) => { const p = map.get(n.id); if (!p) return; pos[i * 3] = p.x; pos[i * 3 + 1] = -p.y; if (p.s) scl[i] = p.s; });
    hide(v, pos, scl);
    place(v, pos, scl);
    S.lay[v] = { pos, scl, meta: map.meta };
  }
}

// leaf R — at its parent's point j shifted by d down the world y: in flat views and in 3D (the camera turns around y, the tilt
// is small) that is down the screen — the parent's label to its right and the leaf's tip do not overlap
function pin(pos, { R, j, d }) {
  for (let a = 0; a < 3; a++) pos[R * 3 + a] = j >= 0 ? pos[j * 3 + a] : 0;
  pos[R * 3 + 1] -= d;
}

export { layoutFlat, flatFromBrain, stepSim, grab, dragTo, drop, computeLayouts };
