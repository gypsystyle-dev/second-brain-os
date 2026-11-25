// Layout of the links view — code shared by the browser and the builder: web/layouts.js (the page, d3 is global) and
// scripts/layout_flat.mjs (node, d3 — required from vendor) call the same thing so that positions from brain.json and from the simulation
// in the browser do not drift apart. No DOM, three or state: constants C and d3 are parameters.

// node radius (world units) — from degree and kind; it takes part in collisions, so it lives here
function nodeRadius(n, C) {
  const small = n.kind === "run" || n.kind === "task";
  return C.NODE_SCALE * (n.kind === "area" ? C.R_AREA : Math.min(C.R_MAX, (C.R_MIN + C.R_K * Math.sqrt(n.degree || 0)) * (small ? C.R_SMALL : 1)));
}

// links: a cloud in 3D. Start — a flat d3-force with the same forces (synchronously until it cools, ≤ SIM_TICKS),
// then z — a spread deterministic by id, and our own 3D simulation with the same forces on three axes (d3 7.9 does only 2D,
// no extra libraries), also until it cools. y up — as on screen. Mutates the nodes (x, y, z; vx = vy = vz = 0) and the links
// (source/target — nodes, as after d3.forceLink); returns the tick counts and the 3D simulation (it lives on in layouts.js).
// Start — the d3 placement (phyllotaxis of d3-force initializeNodes: radius 10·√(0.5+i), angle i·π(3−√5)), rounded to 0.001:
// Math.cos/sin in node 24 and Chrome differ in the last bit (e.g. sin(2.5)), and the simulation is chaotic — without
// rounding the builder and ?sim positions differ by tens of units by tick 50. Previous x, y (a file with positions under ?sim)
// are overwritten by this same start
function flatLayout(nodes, links, C, d3) {
  const ang = Math.PI * (3 - Math.sqrt(5)), r3 = (v) => Math.round(v * 1000) / 1000;
  nodes.forEach((n, i) => { const r = 10 * Math.sqrt(0.5 + i); n.x = r3(r * Math.cos(i * ang)); n.y = r3(r * Math.sin(i * ang)); });
  const sim = d3.forceSimulation(nodes)
    .force("link", d3.forceLink(links).id((n) => n.id)
      .distance((l) => (l.type === "parent" ? C.LINK_DIST_PARENT : C.LINK_DIST)))
    .force("charge", d3.forceManyBody().strength(C.CHARGE).distanceMax(C.CHARGE_MAX))
    .force("collide", d3.forceCollide((n) => n.r + C.COLLIDE_PAD))
    .force("x", d3.forceX(0).strength(C.CENTER))
    .force("y", d3.forceY(0).strength(C.CENTER))
    .alphaDecay(C.ALPHA_DECAY)
    .stop();
  let ticks2d = 0, ticks3d = 0;
  for (; ticks2d < C.SIM_TICKS && sim.alpha() > sim.alphaMin(); ticks2d++) sim.tick();
  let r2 = 0;
  for (const n of nodes) { n.y = -n.y; r2 = Math.max(r2, Math.hypot(n.x, n.y)); }
  for (const n of nodes) { n.z = (hash01(n.id) * 2 - 1) * r2 * C.Z_SPREAD; n.vx = n.vy = n.vz = 0; }
  const s3 = sim3(links, C, 1);
  for (; ticks3d < C.SIM_TICKS && s3.alpha > s3.alphaMin; ticks3d++) tick3(s3, nodes, C);
  return { ticks2d, ticks3d, sim: s3 };
}

// 3D simulation along links (source/target — nodes): springs as d3.forceLink: strength 1/min(degrees of the ends), the offset —
// larger at the end with the smaller degree
function sim3(links, C, alpha) {
  const deg = new Map();
  for (const l of links) for (const n of [l.source, l.target]) deg.set(n, (deg.get(n) || 0) + 1);
  return { alpha, alphaMin: 0.001, alphaTarget: 0, ls: links.map((l) => {
    const a = deg.get(l.source), b = deg.get(l.target);
    return { s: l.source, t: l.target, d: l.type === "parent" ? C.LINK_DIST_PARENT : C.LINK_DIST, k: 1 / Math.min(a, b), b: a / (a + b) };
  }) };
}
const hash01 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

// grid cells: an integer key from three indices (±1024 cells per axis)
const cellOf = (v, g) => Math.floor(v / g) + 1024;
const key = (i, j, k) => (i * 2048 + j) * 2048 + k;

// one tick of the 3D simulation, formulas and force order as in d3-force: alpha -> springs -> repulsion -> collisions -> center ->
// velocities (decay 0.4, fx/fy/fz — the node is held)
function tick3(sim, ns, C) {
  const a = sim.alpha += (sim.alphaTarget - sim.alpha) * C.ALPHA_DECAY;
  for (const l of sim.ls) {
    const s = l.s, t = l.t;
    let dx = t.x + t.vx - s.x - s.vx, dy = t.y + t.vy - s.y - s.vy, dz = t.z + t.vz - s.z - s.vz;
    const d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - l.d) / d * a * l.k;
    dx *= k; dy *= k; dz *= k;
    t.vx -= dx * l.b; t.vy -= dy * l.b; t.vz -= dz * l.b;
    s.vx += dx * (1 - l.b); s.vy += dy * (1 - l.b); s.vz += dz * (1 - l.b);
  }
  charge(ns, C.CHARGE * a, C);
  collide(ns, C);
  const c = C.CENTER * a;
  for (const n of ns) {
    n.vx -= n.x * c; n.vy -= n.y * c; n.vz -= n.z * c;
    if (n.fx == null) { n.x += n.vx *= 0.6; n.y += n.vy *= 0.6; n.z += n.vz *= 0.6; }
    else { n.x = n.fx; n.y = n.fy; n.z = n.fz; n.vx = n.vy = n.vz = 0; }
  }
}

// repulsion on a grid (instead of the Barnes–Hut tree of d3): neighbor cells 3×3×3 — exactly per node, far ones — as one point
// at the cell's center of mass; force as d3.forceManyBody (∝ 1/r, limit CHARGE_MAX, minimum distance 1)
function charge(ns, st, C) {
  const g = C.GRID, cells = new Map(), dmax2 = C.CHARGE_MAX * C.CHARGE_MAX;
  for (const n of ns) {
    const i = cellOf(n.x, g), j = cellOf(n.y, g), k = cellOf(n.z, g), id = key(i, j, k);
    let c = cells.get(id);
    if (!c) cells.set(id, c = { i, j, k, x: 0, y: 0, z: 0, m: 0, ns: [] });
    c.x += n.x; c.y += n.y; c.z += n.z; c.m++; c.ns.push(n);
  }
  const list = [...cells.values()];
  for (const c of list) { c.x /= c.m; c.y /= c.m; c.z /= c.m; }
  for (const n of ns) {
    const i = cellOf(n.x, g), j = cellOf(n.y, g), k = cellOf(n.z, g);
    let fx = 0, fy = 0, fz = 0;
    for (const c of list) {
      if (Math.abs(c.i - i) <= 1 && Math.abs(c.j - j) <= 1 && Math.abs(c.k - k) <= 1) {
        for (const m of c.ns) {
          if (m === n) continue;
          const dx = m.x - n.x, dy = m.y - n.y, dz = m.z - n.z;
          let l = dx * dx + dy * dy + dz * dz;
          if (!l) continue;
          if (l < 1) l = Math.sqrt(l);
          fx += dx / l; fy += dy / l; fz += dz / l;
        }
      } else {
        const dx = c.x - n.x, dy = c.y - n.y, dz = c.z - n.z, l = dx * dx + dy * dy + dz * dz;
        if (l < dmax2) { fx += dx * c.m / l; fy += dy * c.m / l; fz += dz * c.m / l; }
      }
    }
    n.vx += fx * st; n.vy += fy * st; n.vz += fz * st;
  }
}

// collisions as d3.forceCollide (radius r + COLLIDE_PAD, on predicted positions, each pair once), on a grid
// with a cell at least two largest radii wide
function collide(ns, C) {
  let rmax = 0;
  for (const n of ns) rmax = Math.max(rmax, n.r + C.COLLIDE_PAD);
  const g = 2 * rmax, cells = new Map();
  for (const n of ns) {
    const id = key(cellOf(n.x + n.vx, g), cellOf(n.y + n.vy, g), cellOf(n.z + n.vz, g));
    let c = cells.get(id);
    if (!c) cells.set(id, c = []);
    c.push(n);
  }
  for (const n of ns) {
    const xi = n.x + n.vx, yi = n.y + n.vy, zi = n.z + n.vz, ri = n.r + C.COLLIDE_PAD, ri2 = ri * ri;
    const i0 = cellOf(xi, g), j0 = cellOf(yi, g), k0 = cellOf(zi, g);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (let k = k0 - 1; k <= k0 + 1; k++) {
      const c = cells.get(key(i, j, k));
      if (c) for (const m of c) {
        if (m.index <= n.index) continue;
        const rj = m.r + C.COLLIDE_PAD, r = ri + rj;
        let dx = xi - m.x - m.vx, dy = yi - m.y - m.vy, dz = zi - m.z - m.vz, l = dx * dx + dy * dy + dz * dz;
        if (l >= r * r) continue;
        if (!l) { dx = 1e-6; l = 1e-12; }
        l = Math.sqrt(l); l = (r - l) / l;
        const w = rj * rj / (ri2 + rj * rj);
        dx *= l; dy *= l; dz *= l;
        n.vx += dx * w; n.vy += dy * w; n.vz += dz * w;
        m.vx -= dx * (1 - w); m.vy -= dy * (1 - w); m.vz -= dz * (1 - w);
      }
    }
  }
}

export { nodeRadius, flatLayout, sim3, tick3, hash01 };
