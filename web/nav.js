// Arrows along links: with node X selected ← → page
// through its links in a circle in the order of the links row of the bottom bar (candOrder: by degree descending, ties — by name); the list
// is fixed by the first press (S.candList) and reset by a selection change, deselection, reload and leaves.
// The current link — S.cand, owned only by this module (setCand): the line X—candidate in the selection color (scene.updateHot/tintHot), the
// candidate label in it too with a ring (labels.js). State only, no DOM — the bar (bar.js)
// redraws .cur and "k / N" from S.cand itself. S.hover is not touched.
// ↑ / Enter — follow the link (X goes to history), ↓ / Backspace — back in history; Escape (input.js) clears it.
import { C, $ } from "./config.js";
import { S, visible } from "./state.js";
import { updateHot, worldPx } from "./scene.js";
import { dname } from "./labels.js";
import { flyNode } from "./sel.js";
import { framePair } from "./views.js";

const HIST_MAX = 50;
const hist = [];
let listSel = -1; // for which selection S.candList was built (-1 — no list)
let wp0 = 0; // world size of a pixel the candidate line thickness was built for

// order of the links of node sel — one for the arrows and the links row of the bar: only those visible on the graph (leaves rule),
// by degree descending, ties — by name (as on the graph); whether the neighbor is on screen does not matter
const candOrder = (sel) => [...S.adj[sel]].filter((j) => visible(j))
  .sort((a, b) => (S.nodes[b].degree || 0) - (S.nodes[a].degree || 0) || dname(S.nodes[a]).localeCompare(dname(S.nodes[b]), "ru"));

const cand = () => (listSel === S.sel ? S.cand : -1);

function quiet() { // remove the candidate and the selection color of the line
  S.cand = -1; S.candList = []; listSel = -1;
  updateHot();
  S.dirty = true;
}

// make the link to node i current (arrows, a click and scrolling of the bar's links row); the list — on the first call for this selection.
// false — i is not a link of the selected node
function setCand(i) {
  if (S.sel < 0) return false;
  if (listSel !== S.sel) { S.candList = candOrder(S.sel); listSel = S.sel; }
  const k = S.candList.indexOf(i);
  if (k < 0) return false;
  // a real change — the camera frames the pair; a repeated call with the same i (a chip tap, then settle) leaves the camera alone
  if (i !== S.cand) framePair(S.sel, i, C.PAIR_MS);
  S.cand = i; wp0 = worldPx();
  updateHot();
  S.dirty = true;
  return true;
}

function go(j) {
  hist.push(S.sel);
  if (hist.length > HIST_MAX) hist.shift();
  quiet();
  flyNode(j);
}

function back() {
  if (!hist.length) return false;
  quiet();
  flyNode(hist.pop());
  return true;
}

// ← → (d = −1 / 1): the first → — the first row of the list, ← — the last
function cycle(d) {
  if (listSel !== S.sel) { S.candList = candOrder(S.sel); listSel = S.sel; }
  const N = S.candList.length;
  if (!N) return false;
  const k = S.candList.indexOf(cand());
  return setCand(S.candList[k < 0 ? (d > 0 ? 0 : N - 1) : (k + d + N) % N]);
}

// every frame (gl.js): the selection changed (click, search, follow, back, deselect) — the candidate is removed;
// zoom changed the pixel size — the candidate line is rebuilt (its thickness is a one-pixel offset in the world)
function tick() {
  if (listSel >= 0 && S.sel !== listSel) quiet();
  if (cand() >= 0) { const wp = worldPx(); if (Math.abs(wp - wp0) > 0.05 * wp0) { wp0 = wp; updateHot(); S.dirty = true; } }
}

// keys (input.js): true — the action was done (preventDefault needed), false — leave it to the browser
function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return false;
  if (S.sel < 0 || !$("viewer").hidden) return false; // the file viewer is open — arrows scroll the text
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") return cycle(e.key === "ArrowRight" ? 1 : -1);
  if (e.key === "ArrowUp") { const c = cand(); if (c < 0) return false; go(c); return true; }
  if (e.key === "Enter") { const b = $("n-open"); if (b.disabled) return false; b.click(); return true; } // as the OPEN button
  if (e.key === "ArrowDown" || e.key === "Backspace") return back();
  return false;
}

const clearHistory = () => { hist.length = 0; };
const canBack = () => hist.length > 0; // "‹" in the bar

export { cycle, back, go, tick, onKey, clearHistory, canBack, quiet, setCand, candOrder, cand as candidate };
