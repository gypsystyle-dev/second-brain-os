#!/usr/bin/env node
// Probe of the cost of selecting a node: its own headless Chrome over CDP (a bare node 24 WebSocket, no dependencies), the page with ?perf,
// a fixed scenario through window.__os (gl.js) and the web/perf.js profiler. Prints a Markdown table per step, writes JSON.
//   node scripts/probe_select.mjs --url http://127.0.0.1:<port>/?perf [--mobile] [--chrome <path>] [--cdp-port 9470]
//        [--out <json>] [--window 6000] [--leaf <id>] [--hub <id>]   (steps 9–10 have their own windows: 4 s and "until the simulation rests", ≤ 8 s)
//        [--shots <dir>]   instead of the scenario: the start checks and a screenshot of every view (see shots() below)
//        [--no-hud]        with --shots: hide the ?perf indicator #perf-hud in the screenshots (e.g. for docs/screenshot-links.png)
// The server is your own server.py instance on a copy of data/ (the probe never touches a running one). No thresholds here: there are none before a measurement.
// Work outside the JS profile: deltas of CDP Performance.getMetrics over the step window (recalc_n, recalc_ms, layout_n, layout_ms,
// script_ms) and counters at the end of the window: three programs and geometries (renderer.info), chips of the bar strip; step 5a idle-sel — 6 s of rest
// with a selected hub (the cost of "just selected").
// Steps 9 tap and 10 drag go through the pointer — CDP Input.dispatchTouchEvent (--mobile) / dispatchMouseEvent at the hub point
// (__os.nodeXY), not through a hook: selectId bypasses pointerdown -> grab and would hide the simulation warm-up; columns sim_ticks, sync_n —
// deltas of __os.simTicks / __os.syncN over the step window.
// Step 6 cand-next×3 — columns cam_moved (__os.cam() before the first candNext and PAIR_CHECK_MS after it
// differ) and pair_in ("k/3": PAIR_CHECK_MS after each candNext the selected node and the candidate are inside the free part of the
// canvas F shrunk by PAIR_PAD; F — as freeArea in views.js: above #bar, on --mobile also under .bar), pair_xy — their points.
// With a selected node the bottom of F is the top of the strip (#b-strip + --strip-lift), without a selection #bar is hidden —
// the bottom of F is the bottom of the canvas (on --mobile — the tabs), as barH.
// Pair check window PAIR_CHECK_MS 1000 (the pair flight is 800 ms); step 5 fly-hub — column fly_ms: from the return of
// flyId (S.fly.t0 is set at its end) to the rAF frame in which __os.fly became false (null — the flight did not end within the window).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const A = { chrome: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "cdp-port": "9470", window: "6000" };
for (let k = 2; k < process.argv.length; k++) {
  const a = process.argv[k];
  if (!a.startsWith("--")) fail(`unexpected argument ${a}`);
  const key = a.slice(2);
  if (key === "mobile" || key === "no-hud") A[key] = true;
  else if (k + 1 < process.argv.length) A[key] = process.argv[++k];
  else fail(`no value for ${a}`);
}
if (!A.url) fail("--url http://127.0.0.1:<port>/?perf is required");
const PORT = +A["cdp-port"], WIN = +A.window;
const LONG = 16.7, OK_MS = 33, CALM_MS = 1000; // jank — excess over a 60 Hz frame; "normal" — all frames ≤ 33 ms for 1 s in a row
const PAIR_CHECK_MS = 1000, PAIR_PAD = 40; // the pair flight C.PAIR_MS 800 ms + margin; padding — C.PAIR_PAD
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

function fail(why) { process.stderr.write(`probe_select: ${why}\n`); process.exit(1); }

// ---------- Chrome and CDP ----------
let chrome = null, prof = null;
// close our own Chrome (by the process handle, i.e. by PID) and delete its profile; on a failure (exit) — without waiting, the profile may stay
async function shutdown() {
  if (chrome && chrome.exitCode === null) { const gone = new Promise((r) => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(5000)]); }
  if (prof) { try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is in a temp folder — the system cleans it */ } prof = null; }
}
process.on("exit", () => { if (chrome && chrome.exitCode === null) chrome.kill(); });

async function launch() {
  prof = fs.mkdtempSync(path.join(os.tmpdir(), "probe-select-"));
  chrome = spawn(A.chrome, [`--headless=new`, `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
    "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
  chrome.on("error", (e) => fail(`Chrome did not start: ${e.message}`));
  for (let t = 0; t < 100; t++) {
    try { return await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(150); }
  }
  fail(`CDP did not answer on port ${PORT}`);
}

async function tab() {
  const tgt = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("WebSocket to the tab did not open")); });
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  ws.onclose = () => { for (const r of pend.values()) r({ error: { message: "the tab closed" } }); pend.clear(); };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pend.set(i, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`${expr.slice(0, 80)}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  return { send, ev, errors };
}

// ---------- step metrics from the P.snapshot() snapshot ----------
const r1 = (x) => Math.round(x * 10) / 10;
function metrics(s, t0) {
  const fr = s.frames.filter(([t]) => t >= t0), dts = fr.map(([, d]) => d);
  // normal: the first CALM_MS window without frames longer than OK_MS; T — the end of the last long frame before it
  let T = t0;
  for (const [t, d] of fr) if (d > OK_MS) { if (t - T <= CALM_MS) T = t; else break; }
  const top = (box) => Object.entries(box).sort((a, b) => b[1].ms - a[1].ms).slice(0, 3).map(([k, v]) => [k, r1(v.ms)]);
  return {
    call_ms: r1(s.outer), frames: fr.length,
    long50: dts.filter((d) => d > 50).length, long100: dts.filter((d) => d > 100).length,
    max_ms: r1(dts.length ? Math.max(...dts) : 0), jank_ms: r1(dts.reduce((a, d) => a + Math.max(0, d - LONG), 0)),
    recover_s: T + CALM_MS <= s.t ? Math.round((T - t0) / 10) / 100 : "none", // seconds, 10 ms step
    top: top(s.phases), top_events: top(s.events), phases: s.phases, events: s.events,
    programs: s.gl?.programs ?? null, geometries: s.gl?.geometries ?? null, textures: s.gl?.textures ?? null, strip: s.dom.strip, nlabels: s.dom.nlabels,
  };
}

// CDP Performance.getMetrics: tab counters since it opened; a step — end minus start of the window (durations — s -> ms)
const PM = { recalc_n: "RecalcStyleCount", recalc_ms: "RecalcStyleDuration", layout_n: "LayoutCount", layout_ms: "LayoutDuration", script_ms: "ScriptDuration" };
async function pm(send) {
  const m = Object.fromEntries((await send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
  return Object.fromEntries(Object.entries(PM).map(([k, n]) => [k, m[n] ?? 0]));
}
const pmDelta = (a, b) => Object.fromEntries(Object.keys(PM).map((k) => [k, k.endsWith("_ms") ? r1((b[k] - a[k]) * 1000) : b[k] - a[k]]));

// the WebGL GPU of headless Chrome (for the "how it was measured" line); a separate canvas — after the scenario, it does not affect the measurement
const GPU = `(() => { const g = document.createElement("canvas").getContext("webgl"), x = g && g.getExtension("WEBGL_debug_renderer_info");
  return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : null; })()`;

const hubOf = (brain) => {
  const k = new Map();
  for (const n of brain.nodes) if (n.kind !== "area") k.set(n.area, (k.get(n.area) || 0) + 1);
  const a = [...k].sort((x, y) => y[1] - x[1])[0];
  return a ? "area:" + a[0] : null;
};

// ---------- --shots <dir>: start checks and screenshots of every view ----------
// A fresh profile (empty localStorage) at 1280×800 (desktop) or 390×844 (--mobile): the view the page starts in, the order of
// the view chips, the T key (must change nothing: no view change, no localStorage write, no page error), then every view in chip
// order — a click on its chip, 2.5 s, a PNG <dir>/<desktop|mobile>-<k>-<view>.png and whether the credit line is visible (not covered).
// --mobile also selects the hub and opens the "⋯" menu: <dir>/mobile-menu.png and whether the credit is in it. Writes <dir>/<profile>.json.
async function shots(send, ev, errors, ver) {
  const prof = A.mobile ? "mobile" : "desktop", [w, h] = A.mobile ? [390, 844] : [1280, 800];
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: !!A.mobile });
  await send("Page.navigate", { url: A.url });
  const tl = Date.now();
  while (!(await ev(`!!window.__os && performance.getEntriesByName("os:first-frame").length > 0`).catch(() => false))) {
    if (Date.now() - tl > 240000) fail(`the page did not reach os:first-frame in 240 s${errors.length ? ": " + errors[0] : ""}`);
    await sleep(250);
  }
  if (A["no-hud"]) await ev(`(() => { const s = document.createElement("style"); s.textContent = "#perf-hud { display: none !important; }"; document.head.append(s); })()`);
  await sleep(2500);
  fs.mkdirSync(A.shots, { recursive: true });
  const cur = () => ev(`document.querySelector(".views .view.on").dataset.view`);
  const credit = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
    const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.right > innerWidth || r.bottom > innerHeight) return false;
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === e || e.contains(t))
      && e.textContent.trim().startsWith("Second Brain OS · by "); })()`);
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    const f = path.join(A.shots, `${name}.png`);
    fs.writeFileSync(f, Buffer.from(data, "base64"));
    return f;
  };
  const out = { url: A.url, profile: prof, viewport: [w, h], chrome: ver.Browser, local_storage_keys: await ev(`Object.keys(localStorage)`) };
  out.start_view = await cur();
  out.views = await ev(`[...document.querySelectorAll(".views .view")].map((e) => e.dataset.view)`);
  // T: in orbit (where the torus toggle used to live) and in links
  const keyT = async () => {
    const ls0 = await ev(`JSON.stringify(localStorage)`), v0 = await cur(), e0 = errors.length;
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "t", code: "KeyT", text: type === "keyDown" ? "t" : undefined, windowsVirtualKeyCode: 84 });
    await sleep(1200);
    return (await ev(`JSON.stringify(localStorage)`)) === ls0 && (await cur()) === v0 && errors.length === e0 && !(await ev(`!!document.getElementById("b-shape")`));
  };
  await ev(`document.querySelector('.views .view[data-view="orbit"]').click()`); await sleep(1500);
  const tOrbit = await keyT();
  await ev(`document.querySelector('.views .view[data-view="links"]').click()`); await sleep(1500);
  out.key_t_noop = tOrbit && (await keyT());
  out.shots = [];
  for (const [k, v] of out.views.entries()) {
    await ev(`document.querySelector('.views .view[data-view="${v}"]').click()`);
    await sleep(2500);
    out.shots.push({ view: v, active: (await cur()) === v, credit: await credit("#credit"), file: await shot(`${prof}-${k + 1}-${v}`) });
  }
  if (A.mobile) {
    await ev(`document.querySelector('.views .view[data-view="links"]').click()`); await sleep(1500);
    const hub = hubOf(await (await fetch(new URL("/data/brain.json", A.url))).json());
    await ev(`__os.selectId(${JSON.stringify(hub)})`); await sleep(1200);
    await ev(`document.getElementById("n-more").click()`); await sleep(600);
    out.menu = { hub, credit: await credit(".b-menu .m-credit"), file: await shot("mobile-menu") };
  }
  out.errors = errors;
  fs.writeFileSync(path.join(A.shots, `${prof}.json`), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
}

// ---------- scenario ----------
async function main() {
  const ver = await launch();
  const { send, ev, errors } = await tab();
  await send("Runtime.enable"); await send("Page.enable"); await send("Performance.enable");
  if (A.mobile) {
    await send("Emulation.setDeviceMetricsOverride", { width: 393, height: 852, deviceScaleFactor: 1, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  } else await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  if (A.shots) return shots(send, ev, errors, ver);
  await send("Page.navigate", { url: A.url });
  const tl = Date.now();
  while (!(await ev(`!!window.__os && performance.getEntriesByName("os:first-frame").length > 0`).catch(() => false))) {
    if (Date.now() - tl > 240000) fail(`the page did not reach os:first-frame in 240 s (window.__os exists only with ?perf)${errors.length ? ": " + errors[0] : ""}`);
    await sleep(250);
  }
  const ready_ms = await ev(`Math.round(performance.getEntriesByName("os:ready")[0].duration)`);
  // default leaf — the first file node with degree 1 in brain.json (the same file the page uses);
  // default hub — the area node with the most members (as web/bisect.js)
  const brain = await (await fetch(new URL("/data/brain.json", A.url))).json();
  const leaf = A.leaf || brain.nodes.find((n) => n.degree === 1 && n.kind === "file")?.id;
  A.hub ||= hubOf(brain);
  for (const id of [leaf, A.hub]) if (!id || (await ev(`__os.nodeIndex(${JSON.stringify(id)})`)) < 0) fail(`node ${id} is not on the map`);
  const info = await ev(`({ hidden: document.hidden, w: innerWidth, h: innerHeight, ua: navigator.userAgent })`);
  if (info.hidden) fail("the tab is hidden — frames stand still");
  await sleep(5000); // step 0 — 5 s without actions after os:ready

  const L = JSON.stringify(leaf), H = JSON.stringify(A.hub);
  // [number, name, action]; 5a is inserted without renumbering the rest
  const steps = [[0, "idle", ""], [1, "select-leaf", `__os.selectId(${L})`], [2, "fly-leaf", `__os.flyId(${L})`], [3, "deselect", "__os.deselect()"],
    [4, "select-hub", `__os.selectId(${H})`], [5, "fly-hub", `__os.flyId(${H})`], ["5a", "idle-sel", ""], [6, "cand-next x3", "__os.candNext()"],
    [7, "enter", "__os.enter()"], [8, "deselect", "__os.deselect()"]];
  const rows = [];
  const cnt = () => ev(`[__os.simTicks, __os.syncN]`);
  // the selected node and the candidate inside F with padding PAIR_PAD (canvas px, as nodeXY); [in frame, point of the selected, point of the candidate]
  const PAIR_IN = `(() => { const g = document.getElementById("stage").getBoundingClientRect(), P = ${PAIR_PAD};
    const bar = document.getElementById("bar"), lift = parseFloat(getComputedStyle(bar).getPropertyValue("--strip-lift")) || 0;
    let y = 0, h = g.height - (bar.hidden ? 0 : document.getElementById("b-strip").offsetHeight + lift);
    if (${!!A.mobile}) { const top = Math.max(0, document.querySelector(".bar").getBoundingClientRect().bottom - g.top); y = top; h -= top; }
    const a = __os.sel && __os.nodeXY(__os.sel), b = __os.cand && __os.nodeXY(__os.cand);
    const ok = (p) => !!p && p[0] >= P && p[0] <= g.width - P && p[1] >= y + P && p[1] <= y + h - P;
    const r = (p) => p && p.map((v) => Math.round(v));
    return [ok(a) && ok(b), r(a), r(b)]; })()`;
  for (const [k, name, act] of steps) {
    const cand = name.startsWith("cand-next"), camA = cand ? await ev(`__os.cam()`) : null;
    const w0 = Date.now(), m0 = await pm(send), c0 = await cnt();
    const fly = name === "fly-hub"; // rAF after the gl.js frame (that one was registered earlier) — its timestamp is the end of the flight
    const [t0, ret] = await ev(`(() => { __os.perf.reset(); const t = performance.now(); const r = ${act || "null"};
      ${fly ? `window.__flyMs = null; const f0 = performance.now(); const w = (ts) => { if (__os.fly) requestAnimationFrame(w); else window.__flyMs = ts - f0; }; requestAnimationFrame(w);` : ""}
      return [t, r ?? null]; })()`);
    const extra = {};
    if (cand) {
      const pairs = [];
      for (const at of [0, 1000, 2000]) {
        if (at) { await sleep(w0 + at - Date.now()); await ev(act); }
        await sleep(w0 + at + PAIR_CHECK_MS - Date.now());
        if (!at) extra.cam_moved = (await ev(`__os.cam()`)).some((v, j) => Math.abs(v - camA[j]) > 1e-6);
        pairs.push(await ev(PAIR_IN));
      }
      extra.pair_in = `${pairs.filter((p) => p[0]).length}/3`;
      extra.pair_xy = pairs.map((p) => [p[1], p[2]]);
    }
    await sleep(w0 + WIN - Date.now());
    if (fly) extra.fly_ms = await ev(`window.__flyMs === null ? null : Math.round(window.__flyMs)`);
    const snap = await ev(`__os.perf.snapshot()`), c1 = await cnt();
    rows.push({ step: k, name, ret, ...metrics(snap, t0), ...pmDelta(m0, await pm(send)), sim_ticks: c1[0] - c0[0], sync_n: c1[1] - c0[1], ...extra });
  }

  // steps 9–10: the node point in the viewport (nodeXY — canvas px) and a check that the canvas is under it, not the bar or a label
  const at = async (id) => {
    const r = await ev(`(() => { const p = __os.nodeXY(${JSON.stringify(id)}); if (!p) return null; const b = document.getElementById("graph").getBoundingClientRect(),
      x = b.left + p[0], y = b.top + p[1]; return [x, y, document.elementFromPoint(x, y) === document.getElementById("graph")]; })()`);
    if (!r) fail(`node ${id} is hidden or behind the camera — nodeXY null`);
    if (!r[2]) fail(`node ${id} point ${r[0]},${r[1]} is covered by another element`);
    return [r[0], r[1]];
  };
  const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  const mouse = (type, [x, y]) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  // node — whose screen shift to record (node_dx, node_dy)
  const vstep = async (k, name, node, act, wait) => {
    const N = JSON.stringify(node), m0 = await pm(send), c0 = await cnt(), cam0 = await ev(`__os.cam()`), xy0 = await ev(`__os.nodeXY(${N})`);
    const [t0] = await ev(`(() => { __os.perf.reset(); return [performance.now()]; })()`);
    const held = await act(), dx = (xy) => (xy0 && xy ? r1(xy[0] - xy0[0]) : null);
    await wait();
    const snap = await ev(`__os.perf.snapshot()`), c1 = await cnt(), cam1 = await ev(`__os.cam()`), xy1 = await ev(`__os.nodeXY(${N})`);
    rows.push({ step: k, name, ret: await ev(`__os.sel`), ...metrics(snap, t0), ...pmDelta(m0, await pm(send)), sim_ticks: c1[0] - c0[0], sync_n: c1[1] - c0[1],
      node, node_dx: dx(xy1), node_dy: xy0 && xy1 ? r1(xy1[1] - xy0[1]) : null, held_dx: held === undefined ? null : dx(held),
      cam_moved: cam0.some((v, j) => Math.abs(v - cam1[j]) > 1e-6) });
  };
  // preparation outside the window: the camera at the hub (after 7 enter it is at a neighbor that lies in front of the hub — a tap would pick it), selection off
  await ev(`__os.flyId(${H})`); await sleep(1500); await ev(`__os.deselect()`); await sleep(1500);
  const p9 = await at(A.hub);
  // the press is held 100 ms, like a finger: an instant press+release does not get a single frame under grab, and the warm-up is invisible
  await vstep(9, "tap", A.hub, async () => {
    if (A.mobile) { await touch("touchStart", [p9]); await sleep(100); await touch("touchEnd", []); }
    else { await mouse("mousePressed", p9); await sleep(100); await mouse("mouseReleased", p9); }
  }, () => sleep(4000));
  // the step 10 node — the one selected by the tap: at the hub point a tap takes the node closest to the camera, which can be a neighbor in front of the hub
  const n10 = rows.at(-1).ret ?? A.hub, p10 = await at(n10), path10 = [1, 2, 3, 4, 5, 6].map((j) => [p10[0] + 10 * j, p10[1]]);
  await vstep(10, "drag", n10, async () => {
    if (A.mobile) {
      await touch("touchStart", [p10]);
      for (const p of path10) { await sleep(16); await touch("touchMove", [p]); }
      const xy = await ev(`__os.nodeXY(${JSON.stringify(n10)})`);
      await touch("touchEnd", []);
      return xy;
    } else {
      await mouse("mousePressed", p10);
      for (const p of path10) { await sleep(16); await mouse("mouseMoved", p); }
      await sleep(50); // a frame or two: dragTo already set fx, positions — after a tick
      const xy = await ev(`__os.nodeXY(${JSON.stringify(n10)})`); // the node before release (after it the graph cools and pulls it back)
      await mouse("mouseReleased", path10[5]);
      return xy;
    }
  }, async () => { // window — while simTicks grows (500 ms of rest), at most 8 s
    const tw = Date.now(); let last = await cnt(), still = Date.now();
    while (Date.now() - tw < 8000 && Date.now() - still < 500) {
      await sleep(100); const c = await cnt();
      if (c[0] !== last[0]) { last = c; still = Date.now(); }
    }
  });
  const out = { url: A.url, mobile: !!A.mobile, window_ms: WIN, chrome: ver.Browser, ready_ms, leaf, hub: A.hub, viewport: [info.w, info.h], dpr: await ev("devicePixelRatio"), gpu: await ev(GPU),
    date: new Date().toISOString(), errors, steps: rows };
  if (A.out) fs.writeFileSync(A.out, JSON.stringify(out, null, 1));
  const fmt = (t) => t.map(([k, v]) => `${k} ${v}`).join(", ");
  const lines = [`${ver.Browser} · ${A.mobile ? "mobile 393×852 CPU×4" : "desktop 1600×1000"} · window ${WIN} ms · leaf ${leaf} · hub ${A.hub} · os:ready ${ready_ms} ms`, "",
    "| # | step | call_ms | frames | long50 | long100 | max_ms | jank_ms | recover_s | recalc_n | recalc_ms | layout_n | layout_ms | script_ms | programs | geometries | strip | sim_ticks | sync_n | top phases, ms | top events, ms |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.step} | ${r.name} | ${r.call_ms} | ${r.frames} | ${r.long50} | ${r.long100} | ${r.max_ms} | ${r.jank_ms} | ${r.recover_s} | ${r.recalc_n} | ${r.recalc_ms} | ${r.layout_n} | ${r.layout_ms} | ${r.script_ms} | ${r.programs} | ${r.geometries} | ${r.strip} | ${r.sim_ticks} | ${r.sync_n} | ${fmt(r.top)} | ${fmt(r.top_events)} |`)];
  for (const r of rows.filter((r) => "fly_ms" in r)) lines.push(`step ${r.step} ${r.name}: flight ${r.fly_ms} ms`);
  for (const r of rows.filter((r) => r.pair_in)) lines.push(`step ${r.step} ${r.name}: camera ${r.cam_moved ? "moved" : "still"} · pair in frame ${r.pair_in} · points ${JSON.stringify(r.pair_xy)}`);
  // steps 9–10: the selected node after the step, the screen shift of the step's node, whether the camera moved
  for (const r of rows.filter((r) => r.step === 9 || r.step === 10)) lines.push(`step ${r.step} ${r.name}: selected ${r.ret} · ${r.node} dx ${r.node_dx} dy ${r.node_dy} px (before release dx ${r.held_dx}) · camera ${r.cam_moved ? "moved" : "still"}`);
  if (errors.length) lines.push("", `page errors: ${errors.length}, the first: ${errors[0]}`);
  console.log(lines.join("\n"));
}

main().then(async () => { await shutdown(); process.exit(0); }, async (e) => { await shutdown(); fail(e.message); });
