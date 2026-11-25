// Orbit planet test: web/planet.js on synthetic data without a browser — 6 areas (131, 120, 40, 12, 3, 2 nodes), each with
// an area node, plus the root; every node has a parent link to its area node (as in real data); the first area is a tree:
// a hub with 60 leaves, three branches of 20 with chains of 5, ten isolated nodes; cross-area links — 10 isolated nodes
// to the second area, the ends of five chains to the third. Checks (a)–(g): positions on the sphere, inside caps, caps do not
// overlap, land share, determinism, root not placed; (h)–(k): density, not a disc, speed; (l) coast; (m) area node at the
// cloud centroid; (n)–(q) tree crown; (r) no grid. Prints "ok" with the numbers or the list of failures, exit code 0 / 1.
//   node scripts/test_planet.mjs      run by scripts/test_web.py
import { createRequire } from "node:module";

globalThis.d3 = createRequire(import.meta.url)("../web/vendor/d3.min.js"); // on the page d3 is global, as here
const { planetLayout } = await import("../web/planet.js");

const R = 300, EPS = 1e-6, LAND = 0.18, BASE = 1.2; // BASE — as in planet.js
// synthetic data: sizes — nodes per area; in the first: hub 0000 -> hub leaves (wikilink), three branches of 20 — a head (link to
// the hub), from it a chain of 4 and three chains of 5; ten isolated (parent only); the rest (big input) — chains of 5 from the
// hub leaves; coasts: 10 isolated — to a1/0000–0009, the ends of five chains — to a2/0000–0004
function make(sizes, hub) {
  const items = [{ id: "AGENTS.md", area: "core", sub: "", root: true }], links = [];
  sizes.forEach((size, k) => {
    const area = `a${k}`;
    items.push({ id: `area:${area}`, area, sub: "", isArea: true });
    for (let i = 0; i < size; i++) { const id = `${area}/${String(i).padStart(4, "0")}`; items.push({ id, area, sub: "" }); links.push([id, `area:${area}`, "parent"]); }
  });
  const id = (i) => `a0/${String(i).padStart(4, "0")}`, w = (a, b) => links.push([id(a), id(b), "wikilink"]);
  let i = 1;
  for (; i <= hub; i++) w(0, i);
  for (let h = 0; h < 3; h++) {
    const c = i++;
    w(0, c);
    for (let q = 0; q < 4; q++) for (let j = 0, p = c; j < (q ? 5 : 4); j++, p = i++) w(p, i);
  }
  const iso = i;
  i += 10;
  for (let c = 0; i < sizes[0]; i++, c++) if (c % 5) w(i - 1, i); else w(1 + (c / 5) % hub, i);
  const coast = { a1: d3.range(iso, iso + 10), a2: [4, 9, 14, 19, 24].map((q) => hub + 1 + q) };
  for (const [B, ns] of Object.entries(coast)) ns.forEach((n, q) => links.push([id(n), `${B}/${String(q).padStart(4, "0")}`, "wikilink"]));
  return { items, links, coast };
}

const fails = [];
const ang = (p, q) => Math.acos(Math.max(-1, Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / Math.hypot(...p) / Math.hypot(...q))));
const { items, links, coast: shoreOf } = make([131, 120, 40, 12, 3, 2], 60);
const out = planetLayout(items, links, { R });
const cap = new Map(out.caps.map((c) => [c.area, c]));
if (out.caps.length !== 6) fails.push(`caps ${out.caps.length}, expected 6`);
for (const it of items) {
  const p = out.pos.get(it.id);
  if (it.root) { if (p) fails.push("(g) root in pos"); continue; }
  if (!p) { fails.push(`no position for ${it.id}`); continue; }
  if (Math.abs(Math.hypot(...p) - R) >= EPS) fails.push(`(a) ${it.id}: |P| = ${Math.hypot(...p)}`);
  const c = cap.get(it.area), d = ang(p, c.c);
  if (d > c.a + EPS) fails.push(`(b) ${it.id}: angle ${d.toFixed(4)} > a ${c.a.toFixed(4)}`);
  if (it.isArea && d > EPS) fails.push(`(e) ${it.id}: not at the cap center, angle ${d}`);
}
for (let i = 0; i < out.caps.length; i++) for (let j = i + 1; j < out.caps.length; j++) {
  const A = out.caps[i], B = out.caps[j], d = ang(A.c, B.c);
  if (d < A.a + B.a) fails.push(`(c) ${A.area} and ${B.area} overlap: ${d.toFixed(4)} < ${(A.a + B.a).toFixed(4)}`);
}
const land = out.caps.reduce((t, c) => t + (1 - Math.cos(c.a)) / 2, 0);
if (land <= 0 || land > 0.4 + EPS) fails.push(`(d) land ${land.toFixed(3)} outside (0, 0.4]`); // the crown is denser than 0.87 — land can be below land
const dump = (o) => JSON.stringify([[...o.pos], o.caps]);
if (dump(out) !== dump(planetLayout(items, links, { R }))) fails.push("(f) a second call gave a different result");

// (h) dense: mean angular distance to the nearest neighbor of the same area ≤ 1.3·d0
const N = items.length - 1, d0 = Math.sqrt(LAND * 4 * Math.PI / (0.87 * N)), nn = [];
for (const c of out.caps) {
  const ps = items.filter((it) => it.area === c.area).map((it) => out.pos.get(it.id));
  if (ps.length < 2) continue;
  const m = d3.mean(ps, (p) => d3.min(ps, (q) => (p === q ? Infinity : ang(p, q)))) / d0;
  nn.push(`${c.area} ${m.toFixed(2)}`);
  if (m > 1.3) fails.push(`(h) ${c.area}: nearest neighbor ${m.toFixed(2)}·d0 > 1.3·d0`);
}
// (i) not a disc: the biggest area in the tangent plane of its cap — ratio of the principal axes (PCA) and the share of filled
// 1.5·d0 cells inside the circumscribed circle; at least one is needed: axes ≥ 1.10 or filled ≤ 0.75
const big = out.caps.find((c) => c.area === "a0"), cc = big.c; // c — a unit vector
const e = (() => { const t = [0, 1, 0], k = t[0] * cc[0] + t[1] * cc[1] + t[2] * cc[2], v = t.map((q, j) => q - k * cc[j]), l = Math.hypot(...v); return v.map((q) => q / l); })();
const f = [cc[1] * e[2] - cc[2] * e[1], cc[2] * e[0] - cc[0] * e[2], cc[0] * e[1] - cc[1] * e[0]];
const xy = items.filter((it) => it.area === "a0").map((it) => {
  const p = out.pos.get(it.id).map((v) => v / R), a = ang(p, cc), u = [0, 1, 2].map((j) => p[j] - Math.cos(a) * cc[j]), l = Math.hypot(...u) || 1;
  return [a * (u[0] * e[0] + u[1] * e[1] + u[2] * e[2]) / l, a * (u[0] * f[0] + u[1] * f[1] + u[2] * f[2]) / l];
});
const mx = d3.mean(xy, (p) => p[0]), my = d3.mean(xy, (p) => p[1]);
const sxx = d3.mean(xy, (p) => (p[0] - mx) ** 2), syy = d3.mean(xy, (p) => (p[1] - my) ** 2), sxy = d3.mean(xy, (p) => (p[0] - mx) * (p[1] - my));
const tr = (sxx + syy) / 2, dt = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2), axes = Math.sqrt((tr + dt) / (tr - dt));
const cell = 1.5 * d0, filled = new Set(xy.map(([x, y]) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`));
let inCircle = 0;
for (let gx = Math.floor(-big.a / cell); gx * cell < big.a; gx++) for (let gy = Math.floor(-big.a / cell); gy * cell < big.a; gy++)
  if (Math.hypot((gx + 0.5) * cell, (gy + 0.5) * cell) <= big.a) inCircle++;
const fill = filled.size / inCircle;
if (axes < 1.10 && fill > 0.75) fails.push(`(i) a0 is a disc: axes ${axes.toFixed(2)} < 1.10 and filled ${fill.toFixed(2)} > 0.75`);

// (l) coast: the mean point of first-area nodes linked to B is closer to the center of cap B than the same nodes without
// cross-area links (springs to the tree points are stronger than the coast pull, hence the comparison with itself)
const meanDir = (o, ids) => { const m = [0, 0, 0]; for (const i of ids) o.pos.get(i).forEach((v, q) => { m[q] += v; }); return m; };
const a0ids = items.filter((it) => it.area === "a0").map((it) => it.id), coast = [], cross = (l) => l[1].startsWith("a0/") || !l[0].startsWith("a0/") || l[2] === "parent";
const off0 = planetLayout(items, links.filter(cross), { R }), cap0 = new Map(off0.caps.map((c) => [c.area, c]));
for (const [B, ns] of Object.entries(shoreOf)) {
  const ids = ns.map((q) => `a0/${String(q).padStart(4, "0")}`);
  const dCoast = ang(meanDir(out, ids), cap.get(B).c), dOff = ang(meanDir(off0, ids), cap0.get(B).c);
  coast.push(`${B} ${dCoast.toFixed(3)} < ${dOff.toFixed(3)}`);
  if (dCoast >= dOff) fails.push(`(l) coast to ${B}: ${dCoast.toFixed(3)} rad not closer than without links ${dOff.toFixed(3)}`);
}

// (m) the area node at the centroid of its cloud: angle ≤ 0.05 rad for every area
let mMax = 0;
for (const c of out.caps) {
  const ids = items.filter((it) => it.area === c.area && !it.isArea).map((it) => it.id);
  if (!ids.length) continue;
  const d = ang(meanDir(out, ids), out.pos.get(`area:${c.area}`));
  mMax = Math.max(mMax, d);
  if (d > 0.05) fails.push(`(m) ${c.area}: area node ${d.toFixed(3)} rad from the centroid > 0.05`);
}

// (n)–(p) crown, in a0 layout units (u — radians per unit): (n) a node is at L(w) ± 0.6 from its tree parent, leaves — on one
// of the rows L, L + 0.9, L + 1.8 (± 0.6, ROW 0.9); leaves of sub-fans (a parent with more than 12 leaves) are not checked —
// their stem depends on the sector; (o) hub leaves no closer than 0.5 to each other; (p) nearest-neighbor cv of a0 ≥ 0.3
const u = big.u, P = (i) => out.pos.get(i).map((v) => v / R), du = (a, b) => ang(P(a), P(b)) / u;
const W = new Map(), kids = new Map();
for (const [c, p] of out.parent) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
const size = (v) => W.get(v) ?? (W.set(v, 1 + d3.sum(kids.get(v) || [], size)), W.get(v));
const Lw = (w) => BASE * (0.6 + 0.4 * Math.log2(1 + w)), own = a0ids.filter((i) => i !== "area:a0");
// without children of the area node (the cloud is shifted by its centroid — the tree root is not where the area node is) and
// without coast nodes (they are pulled to the neighbor, l)
const shore = new Set(links.filter((l) => !cross(l)).map((l) => l[0]));
let nMax = 0;
for (const id of own) {
  const p = out.parent.get(id), w = size(id);
  if (p === "area:a0" || shore.has(id) || (w === 1 && (kids.get(p) || []).filter((c) => size(c) === 1).length > 12)) continue;
  const d = du(id, p), L = Lw(w);
  const off = w === 1 ? Math.max(0, L - d, d - (L + 1.8)) : Math.abs(d - L);
  nMax = Math.max(nMax, off);
  if (off > 0.6) fails.push(`(n) ${id}: from parent ${d.toFixed(2)}, L(${w}) = ${L.toFixed(2)}`);
}
const hubLeaves = Array.from({ length: 60 }, (_, q) => `a0/${String(1 + q).padStart(4, "0")}`);
let oMin = Infinity;
for (const a of hubLeaves) for (const b of hubLeaves) if (a < b) oMin = Math.min(oMin, du(a, b));
if (oMin < 0.5) fails.push(`(o) hub leaves closer than 0.5: ${oMin.toFixed(2)}`);
// (r) no grid: nearest-neighbor cv among the 60 hub leaves ≥ 0.2
const nnHub = hubLeaves.map((a) => d3.min(hubLeaves, (b) => (a === b ? Infinity : du(a, b)))), cvHub = d3.deviation(nnHub) / d3.mean(nnHub) * Math.sqrt((nnHub.length - 1) / nnHub.length);
if (cvHub < 0.2) fails.push(`(r) hub leaves in a grid: cv ${cvHub.toFixed(2)} < 0.2`);
const nnA0 = own.map((a) => d3.min(own, (b) => (a === b ? Infinity : du(a, b)))), cv = d3.deviation(nnA0) / d3.mean(nnA0) * Math.sqrt((nnA0.length - 1) / nnA0.length);
if (cv < 0.3) fails.push(`(p) nearest-neighbor cv of a0 ${cv.toFixed(2)} < 0.3`);
// (q) crown determinism: a repeat gives the same positions and the same tree
const dumpQ = (o) => JSON.stringify([[...o.pos], [...o.parent]]);
if (dumpQ(out) !== dumpQ(planetLayout(items, links, { R }))) fails.push("(q) repeat: a different tree or positions");

// (j) determinism and (k) time on 1100 nodes (the first call is honest, with JIT warm-up)
const B = make([700, 280, 90, 20, 6, 4], 280);
const t0 = performance.now(), o1 = planetLayout(B.items, B.links, { R }), ms = performance.now() - t0;
if (dump(o1) !== dump(planetLayout(B.items, B.links, { R }))) fails.push("(j) 1100 nodes: a second call gave a different result");
if (ms > 600) fails.push(`(k) 1100 nodes: ${ms.toFixed(0)} ms > 600`);

console.log(fails.length ? fails.join("\n") : `ok · land ${land.toFixed(3)} · a ${out.caps.map((c) => c.a.toFixed(3)).join(" ")}`);
console.log(`h nearest neighbor / d0: ${nn.join(" · ")}\ni a0: axes ${axes.toFixed(2)}, filled ${fill.toFixed(2)}\nk 1100 nodes: ${ms.toFixed(0)} ms\nl coast (rad to the center of B: nodes linked to B < the same without links): ${coast.join(" · ")}\nm area node <-> centroid, max: ${mMax.toFixed(4)} rad\nn from parent: max deviation ${nMax.toFixed(2)} (≤ 0.6)\no hub leaves: min ${oMin.toFixed(2)} (≥ 0.5)\np nearest-neighbor cv of a0: ${cv.toFixed(2)} (≥ 0.3)\nr nearest-neighbor cv of hub leaves: ${cvHub.toFixed(2)} (≥ 0.2)\nq repeat: ${fails.some((f) => f.startsWith("(q)")) ? "different" : "same"}`);
process.exit(fails.length ? 1 : 0);
