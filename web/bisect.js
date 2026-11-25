// Stall bisect after a selection on a device: only with ?perf&bisect[=<node id>] (loaded by gl.js hooks), the default hub —
// the largest area. 2 s after os:ready — the CASES in order: each is the same hub selection with a set of S.off switches
// (applyOff from gl.js) and an autoRotate "flick" for 300 ms (the OrbitControls damping tail, as from a finger), a 4 s window over P.frames.
// Result — a #bisect table over the HUD, a copy in localStorage sbos-bisect and GET /api/perf-log (server.py -> data/perf-device.jsonl).
// orbitCtl.autoRotate is written here past views.syncSpin — only during the flick; select/deselect set it by the rule themselves.
import { $, el } from "./config.js";
import { S, store } from "./state.js";
import { orbitCtl } from "./scene.js";
import { select, deselect } from "./sel.js";
import { P, jsMs } from "./perf.js";

const START_MS = 2000, PAUSE_MS = 1000, SWIPE_MS = 300, WIN_MS = 4000, OVER_MS = 50;
// the default hub — the area node with the most members (as scripts/probe_select.mjs)
const HUB = () => { const k = new Map(); S.nodes.forEach((n) => n.kind !== "area" && k.set(n.area, (k.get(n.area) || 0) + 1));
  const a = [...k].sort((x, y) => y[1] - x[1])[0]; return a ? "area:" + a[0] : ""; };
// the order is a contract (checked by scripts/test_web.py): base first, all — all eight
const CASES = [
  ["base", []],
  ["bar", ["bar"]],
  ["labels", ["labels"]],
  ["bloom", ["bloom"]],
  ["pulses", ["pulses"]],
  ["hot", ["hot"]],
  ["damp", ["damp"]],
  ["focus", ["focus"]],
  ["snap", ["snap"]],
  ["all", ["bar", "labels", "bloom", "pulses", "hot", "damp", "focus", "snap"]],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const r1 = (x) => Math.round(x * 10) / 10;

// one case: deselect, set the switches, pause; select the hub + flick; window WIN_MS from t0; deselect, pause
async function one(name, off, i, applyOff) {
  deselect(); S.off = new Set(off); applyOff();
  await sleep(PAUSE_MS);
  const js0 = jsMs(P.snapshot().phases), t0 = performance.now();
  select(i);
  orbitCtl.autoRotate = true;
  await sleep(SWIPE_MS);
  orbitCtl.autoRotate = false;
  await sleep(t0 + WIN_MS - performance.now());
  const s = P.snapshot(), fr = s.frames.filter(([t]) => t >= t0 && t < t0 + WIN_MS), sec = [0, 0, 0, 0];
  for (const [t] of fr) sec[Math.min(3, Math.floor((t - t0) / 1000))]++;
  const dts = fr.map(([, d]) => d);
  deselect();
  await sleep(PAUSE_MS);
  return { name, off, frames: fr.length, fpsMin: Math.min(...sec), over50: dts.filter((d) => d > OVER_MS).length,
    maxMs: r1(Math.max(0, ...dts)), jsMs: r1(jsMs(s.phases) - js0) };
}

async function bisect(applyOff) {
  const id = new URLSearchParams(location.search).get("bisect") || HUB(), n = S.byId.get(id);
  const box = el("div");
  box.id = "bisect";
  if (!n) { box.textContent = `bisect: no node ${id}`; $("stage").append(box); return; }
  await sleep(START_MS);
  const cases = [];
  for (const [name, off] of CASES) cases.push(await one(name, off, n.i, applyOff));
  S.off = new Set(); applyOff(); deselect();
  const res = { ua: navigator.userAgent, dpr: devicePixelRatio, w: innerWidth, h: innerHeight, hub: id, ts: new Date().toISOString(), cases };
  const json = JSON.stringify(res);
  store("sbos-bisect", json);
  const rows = ["case    fps min · >50 ms · max ms · js ms", ...cases.map((c) => `${c.name.padEnd(7)} ${c.fpsMin} · ${c.over50} · ${c.maxMs} · ${c.jsMs}`)];
  const show = (line) => { box.textContent = [...rows, line].join("\n"); };
  show("sending…");
  $("perf-hud").hidden = true;
  $("stage").append(box);
  try {
    const r = await fetch("/api/perf-log?d=" + encodeURIComponent(json), { cache: "no-store" });
    show(r.ok ? "sent ok" : `sent fail ${r.status}`);
  } catch {
    show("local only");
  }
}

export { bisect };
