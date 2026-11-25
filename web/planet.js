// Orbit planet: nodes gathered into continents (spherical caps) by area on a sphere of radius R, ocean between continents.
// A continent is a tree crown: a spanning forest over the area's links and a radial balloon layout. No DOM, three or state:
// called only by layouts.js (the page, d3 is global) and by the test scripts/test_planet.mjs (node, d3 from vendor is put into
// globalThis). No random numbers: the same input gives the same output (a transition lands in the same places every time).
//   planetLayout(items, links, opts) -> { pos: Map<id, [x, y, z]>, caps: [{ area, c: [x, y, z], a, u }], parent: Map<id, id> }
//   items: [{ id, area, sub, root?, isArea? }] — visible orbit nodes; sub — key of the leaf sub-fans (province), root — not placed
//   links: [[idA, idB, type?], …] — links between visible nodes: inside an area (without the area node's links) — the
//   continent tree, weight by type W_TYPE; between areas — coasts. u — radians per continent layout unit,
//   parent — tree parent (for children of the root — the area node; for the test)
import { hash01 } from "./flat.js";

const GA = Math.PI * (3 - Math.sqrt(5));
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const cap = (a) => (1 - Math.cos(a)) / 2; // share of the sphere area under a cap of angular radius a
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

// a continent in the tangent plane, length unit — d0. Tree: maximum-weight spanning forest over the links without the area node
// (W_TYPE: parent between files 0.5 — last); each component hangs from the root (the area node) by its best connected node;
// nodes without links are children of the root. Balloon layout: a node's sector is split between its children (w desc, id)
// in proportion to the subtree size w; a child sits in the middle of its sector at distance L(w) = BASE·(0.6 + 0.4·log2(1 + w)),
// its sector is split further; a single child continues the direction with a bend ±BEND·hash01. Leaves: at the root and at a
// parent with more than GROUP_MIN leaves — sub-fans with their own sector and stem, otherwise a shared arc in rows (ring); a
// jitter ±JIT everywhere. Then FIT ticks of d3-force: collision COLL and springs to the tree point SPRING; in the second pass —
// coast: a node is pulled to points dir·(r + 2) towards neighboring continents with force 0.06·min(links, 5). The area node is
// pinned at (0, 0); in the second pass the cloud is shifted by its centroid to (0, 0). Continent radius r — farthest node + 0.6
const W_TYPE = { wikilink: 1, code: 1, mdlink: 1, pointer: 0.7, parent: 0.5 };
// tuned within ±50 % against the gates: BASE 1 -> 1.2, COLL 0.35 -> 0.2, SPRING 0.5 -> 0.25, ROW 0.6 -> 0.9
// (at 0.6 the ±JIT jitter brings neighboring rows closer than 0.5)
const BASE = 1.2, LEAF_GAP = 0.55, ROW = 0.9, ROWS = 3, BEND = 8 * Math.PI / 180;
const FIT = 60, COLL = 0.2, SPRING = 0.25, PULL = 0.06, PULL_MAX = 5;
// sub-fans — at the root and at a parent with more than GROUP_MIN leaves; the stem is at least STEM and at most STEM_MAX branches
// of the whole sector, the inner fan row — FAN0, gap GROUP_GAP, jitter JIT, a row neighbor no closer than MIN_GAP
const GROUP_MIN = 12, STEM = 0.8 * BASE, STEM_MAX = 3, FAN0 = BASE, GROUP_GAP = 0.9, JIT = 0.25, MIN_GAP = 0.5;
const branch = (w) => BASE * (0.6 + 0.4 * Math.log2(1 + w));
// shortcut: collision — an own 2D grid with the d3.forceCollide formula (predicted positions, weight r_j² / (r_i² + r_j²)), like
// collide in flat.js for links: d3.forceCollide on 1100 nodes takes about 510 ms per 250-tick pass. Pairs: inside a cell and
// with four "forward" neighbors — each once; if the radii become very different — go back to d3.forceCollide
const key2 = (i, j) => (i + 4096) * 8192 + j + 4096, FWD = [[1, -1], [1, 0], [1, 1], [0, 1]];
function collide(ns) {
  const g = 2 * d3.max(ns, (n) => n.r);
  return () => {
    const cells = new Map();
    for (const n of ns) {
      const i = Math.floor((n.x + n.vx) / g), j = Math.floor((n.y + n.vy) / g), k = key2(i, j), c = cells.get(k);
      if (c) c.ns.push(n); else cells.set(k, { i, j, ns: [n] });
    }
    const hit = (n, m) => {
      let dx = n.x + n.vx - m.x - m.vx, dy = n.y + n.vy - m.y - m.vy, l = dx * dx + dy * dy;
      const r = n.r + m.r;
      if (l >= r * r) return;
      if (!l) { dx = 1e-6; l = 1e-12; }
      l = Math.sqrt(l); l = (r - l) / l;
      const w = m.r * m.r / (n.r * n.r + m.r * m.r);
      n.vx += dx * l * w; n.vy += dy * l * w; m.vx -= dx * l * (1 - w); m.vy -= dy * l * (1 - w);
    };
    for (const { i, j, ns: a } of cells.values()) {
      for (let p = 0; p < a.length; p++) for (let q = p + 1; q < a.length; q++) hit(a[p], a[q]);
      for (const [di, dj] of FWD) { const c = cells.get(key2(i + di, j + dj)); if (c) for (const n of a) for (const m of c.ns) hit(n, m); }
    }
  };
}
// k — { area, nodes, areaId, links: [[a, b, w]] }; pull — Map(id -> [tx, ty, w]) of the second pass or null
function continent(k, pull) {
  const root = k.areaId ?? "", adj = new Map(k.nodes.map((n) => [n.id, []])), subOf = new Map(k.nodes.map((n) => [n.id, n.sub ?? ""]));
  const es = [];
  for (const [a, b, w] of k.links) {
    adj.get(a).push(b); adj.get(b).push(a); es.push(a < b ? [a, b, w] : [b, a, w]);
  }
  const deg = (id) => adj.get(id).length, byDeg = (a, b) => deg(b) - deg(a) || byName(a, b);
  // maximum-weight forest (Kruskal): weight desc, sum of end degrees desc, id; then each component hangs from the root by its
  // best connected node (degree desc, id) and is walked breadth-first from it; nodes without links are children of the root
  es.sort((e, f) => f[2] - e[2] || deg(f[0]) + deg(f[1]) - deg(e[0]) - deg(e[1]) || byName(e[0], f[0]) || byName(e[1], f[1]));
  const up = new Map(), find = (v) => { while (up.has(v)) { const p = up.get(v); if (up.has(p)) up.set(v, up.get(p)); v = p; } return v; };
  const fadj = new Map(k.nodes.map((n) => [n.id, []]));
  for (const [a, b] of es) { const ra = find(a), rb = find(b); if (ra === rb) continue; up.set(ra, rb); fadj.get(a).push(b); fadj.get(b).push(a); }
  const parent = new Map([[root, null]]), kids = new Map([[root, []], ...k.nodes.map((n) => [n.id, []])]), order = [root];
  for (const s of k.nodes.map((n) => n.id).sort(byDeg)) {
    if (parent.has(s)) continue;
    parent.set(s, root); kids.get(root).push(s); order.push(s);
    for (let q = order.length - 1; q < order.length; q++) for (const v of fadj.get(order[q]).sort(byDeg)) if (!parent.has(v)) { parent.set(v, order[q]); kids.get(order[q]).push(v); order.push(v); }
  }
  const W = new Map();
  for (let i = order.length - 1; i >= 0; i--) { const v = order[i]; W.set(v, 1 + d3.sum(kids.get(v), (c) => W.get(c))); }
  for (const cs of kids.values()) cs.sort((a, b) => W.get(b) - W.get(a) || byName(a, b));
  const at = new Map([[root, [0, 0]]]), put = (c, x, y, t, l) => { at.set(c, [x + l * Math.cos(t), y + l * Math.sin(t)]); return at.get(c); };
  // jitter: ±JIT along the radius; along the arc ±JIT, but no closer than MIN_GAP to the row neighbor (step in units — on the
  // row radius minus JIT, LEAF_GAP is measured there too) — as a share of the step
  const jr = (id) => JIT * (2 * hash01(id + "r") - 1), ja = (id, step) => (2 * hash01(id + "a") - 1) * Math.max(0, Math.min(JIT, (step - MIN_GAP) / 2)) / step;
  // up to GROUP_MIN leaves of a parent (not the root): a shared arc from a0, rows l0, l0 + ROW, …, arc step at least LEAF_GAP; if
  // they do not fit into ROWS rows — the arc grows up to a full circle, then more rows; jitter ±JIT along the radius and ±JIT of the step
  const ring = (ns, x, y, a0, arc, l0) => {
    const fits = (a, l) => Math.max(1, Math.floor(a * (l - JIT) / LEAF_GAP)), cap = (a) => d3.sum(d3.range(ROWS), (r) => fits(a, l0 + r * ROW));
    while (arc < 2 * Math.PI && cap(arc) < ns.length) arc = Math.min(2 * Math.PI, arc * 1.1);
    for (let i = 0, r = 0; i < ns.length; r++) {
      const l = l0 + r * ROW, n = Math.min(ns.length - i, fits(arc, l));
      for (let j = 0; j < n; j++, i++) put(ns[i], x, y, a0 + arc * (j + 0.5 + ja(ns[i], arc * (l - JIT) / n)) / n, l + jr(ns[i]));
    }
  };
  // a sub-fan: 2–3 rows (up to 3 leaves — one) ROW apart, equal leaves per row — the inner row dense, the outer ones sparser;
  // the inner radius — FAN0 or more, so that the row goes with step LEAF_GAP along an arc no wider than π; odd rows shifted by
  // half a step, ±JIT along the radius and the step
  const fanOf = (n) => { const rows = n < 4 ? 1 : n < 10 ? 2 : 3, c = Math.ceil(n / rows), l0 = Math.max(FAN0, c * LEAF_GAP / Math.PI + JIT); return { rows, c, l0, arc: c * LEAF_GAP / (l0 - JIT) }; };
  const fan = (ns, x, y, t, f) => ns.forEach((c, i) => {
    const r = Math.floor(i / f.c), n = Math.min(f.c, ns.length - r * f.c), j = i - r * f.c;
    const l = f.l0 + r * ROW;
    put(c, x, y, t - f.arc / 2 + f.arc * (j + 0.5 + (r % 2 && n === f.c ? 0.5 : 0) + ja(c, f.arc * (l - JIT) / n)) / n, l + jr(c));
  });
  // leaves of the root and of a parent with more than GROUP_MIN leaves — sub-fans: key — province sub if it splits them,
  // otherwise chunks of ≈√n in id order; a sub-fan has its own sector by size, the stem is at least STEM and long enough for
  // the fan width plus GROUP_GAP to fit the sector at the stem's end
  const groups = (ls) => {
    const by = d3.groups(ls, (c) => subOf.get(c));
    if (by.length > 1) return by.map(([key, ns]) => ({ id: "\u0000" + key, ns }));
    const c = Math.max(1, Math.round(Math.sqrt(ls.length))), out = [];
    for (let i = 0; i < ls.length; i += c) out.push({ id: "\u0000" + ls[i], ns: ls.slice(i, i + c) });
    return out;
  };
  const place = (v, x, y, th, span) => {
    const cs = kids.get(v);
    if (!cs.length) return;
    if (cs.length === 1 && v !== root) { const c = cs[0], t = th + BEND * (2 * hash01(c) - 1), [cx, cy] = put(c, x, y, t, branch(W.get(c))); place(c, cx, cy, t, span); return; }
    const leaves = cs.filter((c) => W.get(c) === 1), grouped = v === root || leaves.length > GROUP_MIN;
    const items = cs.filter((c) => grouped ? W.get(c) > 1 : true).map((c) => ({ id: c, w: W.get(c) }));
    if (grouped) for (const g of groups(leaves)) items.push({ id: g.id, w: g.ns.length, ns: g.ns });
    items.sort((p, q) => q.w - p.w || byName(p.id, q.id));
    const tot = d3.sum(items, (it) => it.w), ls = [];
    let a = th - span / 2, la = 0;
    for (const it of items) {
      const sp = span * it.w / tot, t = a + sp / 2;
      if (it.ns) {
        const f = fanOf(it.ns.length), rho = f.l0 + (f.rows - 1) * ROW, wide = 2 * rho * Math.sin(Math.min(Math.PI, f.arc) / 2);
        const stem = Math.max(STEM, Math.min(STEM_MAX * branch(tot), (wide + GROUP_GAP) / sp)); // shortcut: clamped to STEM_MAX branches of the whole sector — in a narrow sector (many sub-fans of one parent) the GROUP_GAP gap is not guaranteed; raise it if fans merge
        if (it.ns.length === 1) put(it.ns[0], x, y, t, STEM); // a sub-fan of one leaf — the leaf at the stem's end
        else fan(it.ns, x + stem * Math.cos(t), y + stem * Math.sin(t), t, f);
      } else if (it.w === 1) { if (!ls.length) la = a; ls.push(it.id); }
      else { const [cx, cy] = put(it.id, x, y, t, branch(it.w)); place(it.id, cx, cy, t, sp); }
      a += sp;
    }
    if (ls.length) ring(ls, x, y, la, span * ls.length / tot, branch(1));
  };
  place(root, 0, 0, 0, 2 * Math.PI);
  // settling: collision and springs to the tree point (and the coast in the second pass)
  const sn = [...at].map(([id, [x, y]]) => ({ id, x, y, hx: x, hy: y, r: COLL, ...(id === root ? { fx: 0, fy: 0 } : {}), ...(pull?.has(id) ? { tx: pull.get(id)[0], ty: pull.get(id)[1], tw: pull.get(id)[2] } : { tx: 0, ty: 0, tw: 0 }) }));
  const sim = d3.forceSimulation(sn).randomSource(d3.randomLcg(0.3)).alphaDecay(1 - Math.pow(0.001, 1 / FIT))
    .force("collide", collide(sn)).force("hx", d3.forceX((n) => n.hx).strength(SPRING)).force("hy", d3.forceY((n) => n.hy).strength(SPRING)).stop();
  if (pull) sim.force("cx", d3.forceX((n) => n.tx).strength((n) => n.tw)).force("cy", d3.forceY((n) => n.ty).strength((n) => n.tw));
  sim.tick(FIT);
  // after the second pass the cloud is shifted by its centroid (without the area node) to (0, 0), the area node goes there too:
  // the cap center follows the cloud, not the cloud the node
  const own = sn.filter((v) => v.id !== root), [ox, oy] = pull && own.length ? [d3.mean(own, (v) => v.x), d3.mean(own, (v) => v.y)] : [0, 0];
  let r = 0;
  k.xy = new Map();
  for (const v of own) { const x = v.x - ox, y = v.y - oy; k.xy.set(v.id, [x, y]); r = Math.max(r, Math.hypot(x, y)); }
  k.r = r + 0.6;
  k.parent = parent;
}

// basis of the tangent plane at point c: e, n (exponential map and coasts of the second pass)
const basis = (c) => { const e = norm(cross(Math.abs(c[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], c)); return [e, cross(c, e)]; };

function planetLayout(items, links = [], opts = {}) {
  const { R = 1, land = 0.18, landMax = 0.4, gap = 0.05, minCap = 0.10, maxCap = 1.1, iters = 300 } = opts;
  const byArea = new Map(), areaOf = new Map(), isArea = new Set();
  let N = 0;
  for (const it of items) {
    if (it.root) continue;
    N++; areaOf.set(it.id, it.area);
    if (!byArea.has(it.area)) byArea.set(it.area, { area: it.area, nodes: [], areaId: undefined, links: [] });
    if (it.isArea) { byArea.get(it.area).areaId = it.id; isArea.add(it.id); } else byArea.get(it.area).nodes.push(it);
  }
  // links without the area node: inside an area — the continent tree, weight by type (not in W_TYPE — 1); between areas — a
  // count towards the neighbor (coasts)
  const crossN = new Map(), inc = (m, id) => m.set(id, (m.get(id) || 0) + 1);
  for (const [a, b, type] of links) {
    const A = areaOf.get(a), B = areaOf.get(b);
    if (A === undefined || B === undefined || a === b || isArea.has(a) || isArea.has(b)) continue;
    if (A === B) { byArea.get(A).links.push([a, b, W_TYPE[type] ?? 1]); continue; }
    for (const [x, o] of [[a, B], [b, A]]) { if (!crossN.has(x)) crossN.set(x, new Map()); inc(crossN.get(x), o); }
  }
  const K = [...byArea.keys()].sort(byName).map((a) => byArea.get(a)), kOf = new Map(K.map((k) => [k.area, k]));
  const pos = new Map();
  if (!K.length) return { pos, caps: [], parent: new Map() };

  // scale s — by density: angle between neighbors d0 = √(land·4π / (0.87·N)), one layout unit = d0 radians;
  // cap angle a_k = s·r_k clamped to [minCap, maxCap]; land above landMax — s shrinks (bisection) down to landMax
  const d0 = Math.sqrt(land * 4 * Math.PI / (0.87 * N));
  const clampA = (a) => Math.min(maxCap, Math.max(minCap, a)), landAt = (s) => K.reduce((t, k) => t + cap(clampA(s * k.r)), 0);
  let s = d0;
  const scale = () => {
    s = d0;
    if (landAt(s) > landMax) { let lo = 0, hi = s; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (landAt(m) < landMax) lo = m; else hi = m; } s = lo; }
    for (const k of K) k.a = clampA(s * k.r);
  };

  // relaxation of the centers: a pair closer than a_i + a_j + gap moves apart along a great circle by the shortfall, the share
  // of the move is inversely proportional to a (the big one moves less); moving point c away from point o (o equal to c —
  // towards an axis, deterministic)
  const away = (c, o) => {
    const d = dot(c, o), t = [c[0] * d - o[0], c[1] * d - o[1], c[2] * d - o[2]];
    return Math.hypot(t[0], t[1], t[2]) > 1e-9 ? norm(t) : norm(cross(c, Math.abs(c[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  };
  const relax = (ord) => {
    const n = ord.length;
    for (let it = 0; it < iters; it++) {
      const mv = ord.map(() => [0, 0, 0]);
      let moved = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const A = ord[i], B = ord[j], need = A.a + B.a + gap, d = Math.acos(Math.max(-1, Math.min(1, dot(A.c, B.c))));
        if (d >= need) continue;
        moved = true;
        const lack = need - d, mi = lack * B.a / (A.a + B.a), mj = lack * A.a / (A.a + B.a);
        const ti = away(A.c, B.c), tj = away(B.c, A.c);
        for (let q = 0; q < 3; q++) { mv[i][q] += ti[q] * mi; mv[j][q] += tj[q] * mj; }
      }
      if (!moved) break;
      ord.forEach((k, i) => { k.c = norm([k.c[0] + mv[i][0], k.c[1] + mv[i][1], k.c[2] + mv[i][2]]); });
    }
  };

  // pass 1: continents without coasts -> radii -> centers: a Fibonacci spiral of K points by descending a, relaxation
  for (const k of K) continent(k, null);
  scale();
  const ord = [...K].sort((a, b) => b.a - a.a || byName(a.area, b.area));
  ord.forEach((k, i) => {
    const y = 1 - 2 * (i + 0.5) / ord.length, rr = Math.sqrt(1 - y * y), th = i * GA;
    k.c = [rr * Math.cos(th), y, rr * Math.sin(th)];
  });
  relax(ord);

  // pass 2: coasts — a node is pulled towards neighboring continents (direction of their centers in the tangent plane, point r + 2),
  // force 0.06·min(links, 5), several neighbors — a weighted mean; radii again, relaxation from the centers of pass 1
  for (const k of K) {
    const [e, nn] = basis(k.c), pull = new Map();
    for (const it of k.nodes) {
      const cn = crossN.get(it.id);
      if (!cn) continue;
      let tx = 0, ty = 0, w = 0;
      for (const [o, cnt] of cn) {
        const oc = kOf.get(o).c, u = dot(oc, e), v = dot(oc, nn), l = Math.hypot(u, v);
        if (l < 1e-9) continue; // the neighbor is exactly opposite — no direction
        const wi = PULL * Math.min(cnt, PULL_MAX);
        tx += wi * u / l * (k.r + 2); ty += wi * v / l * (k.r + 2); w += wi;
      }
      // shortcut: the weight sum is clamped to 1 (the d3.forceX strength limit) — a node with 4+ neighbor areas pulls no harder; fine while they are few
      if (w) pull.set(it.id, [tx / w, ty / w, Math.min(1, w)]);
    }
    continent(k, pull);
  }
  scale();
  relax(ord);

  // onto the sphere — by the exponential map from the cap center: |p| -> angle s_k·|p|, direction — basis e, n of the tangent plane.
  // s_k = s, except for a continent clamped from above by maxCap: there s_k = a_k / r_k — nodes stay inside the cap
  for (const k of K) {
    const c = k.c, sk = Math.min(s, k.a / k.r), [e, nn] = basis(c);
    const put = (id, x, y) => {
      const rho = sk * Math.hypot(x, y), phi = Math.atan2(y, x), cr = Math.cos(rho), sr = Math.sin(rho), cp = Math.cos(phi), sp = Math.sin(phi);
      pos.set(id, [0, 1, 2].map((q) => R * (cr * c[q] + sr * (cp * e[q] + sp * nn[q]))));
    };
    for (const [id, [x, y]] of k.xy) put(id, x, y);
    if (k.areaId !== undefined) put(k.areaId, 0, 0); // the area node — at the continent center
  }
  return { pos, caps: K.map((k) => ({ area: k.area, c: k.c, a: k.a, u: Math.min(s, k.a / k.r) })), parent: new Map(K.flatMap((k) => [...k.parent].filter(([, p]) => p !== null))) };
}

export { planetLayout };
