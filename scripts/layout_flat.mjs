// Layout of the links view in the builder: reads brain.json, computes positions with the same web/flat.js as the page,
// writes x, y, z (2 decimals) into every node and layout {version: 1, ticks2d, ticks3d, ms} into the root; atomic write (.tmp -> rename).
//   node scripts/layout_flat.mjs <brain.json>      called by build_brain.py after writing --out
// Prints one line "layout: N nodes · 2D … ticks · 3D … ticks · T ms"; an error — text to stderr and exit 1.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { flatLayout, nodeRadius } from "../web/flat.js";
import { C } from "../web/config.js";

const d3 = createRequire(import.meta.url)("../web/vendor/d3.min.js"); // the page's UMD build, the same version

try {
  const file = process.argv[2];
  if (!file) throw new Error("a path to brain.json is required");
  const t0 = performance.now();
  const brain = JSON.parse(readFileSync(file, "utf8"));
  // nodes and links — as in web/gl.js load: copies of the nodes with a radius, links only between known nodes
  const nodes = brain.nodes.map((n) => ({ ...n }));
  const ids = new Set(nodes.map((n) => n.id));
  nodes.forEach((n) => { n.r = nodeRadius(n, C); });
  const links = brain.links.filter((l) => ids.has(l.s) && ids.has(l.t)).map((l) => ({ source: l.s, target: l.t, type: l.type }));
  const { ticks2d, ticks3d } = flatLayout(nodes, links, C, d3);
  const r2 = (v) => Math.round(v * 100) / 100;
  brain.nodes.forEach((n, i) => {
    const p = nodes[i];
    if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error(`position of node ${n.id} is not a number`);
    n.x = r2(p.x); n.y = r2(p.y); n.z = r2(p.z);
  });
  const ms = Math.round(performance.now() - t0);
  brain.layout = { version: 1, ticks2d, ticks3d, ms };
  writeFileSync(file + ".tmp", JSON.stringify(brain, null, 1) + "\n");
  renameSync(file + ".tmp", file);
  console.log(`layout: ${nodes.length} nodes · 2D ${ticks2d} ticks · 3D ${ticks3d} ticks · ${ms} ms`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
