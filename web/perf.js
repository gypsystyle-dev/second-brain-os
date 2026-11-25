// Frame and selection-event profiler: only with ?perf. Without the flag P = null, ph/ev return the function as is —
// not a single extra operation in the frame or in events. Read by the probe scripts/probe_select.mjs through window.__os.perf (gl.js).
// P.phases[name] = {ms, calls} — frame phases (gl.js); P.events[name] = {ms, calls, max} — events (wrapped at function entry),
// each call also gets a measure os:ev:<name> (DevTools -> Performance -> Timings). Nested events (select -> relayout,
// setDepth, updateHot) count in their own name and in the outer one; P.outer — the sum of outer calls only (no double counting).
// P.frames — a ring of up to FRAMES frames [t, dt] by the rAF stamp (dt — from the previous frame), frames without a render too.
// snapshot also returns GPU-side counters (gl: renderer.info — gl.js puts it into P.renderer) and DOM ones (dom: chips of the bar
// strip, node labels) — work that is not in the JS profile; P.hud() — an on-screen
// indicator #perf-hud in the corner of .stage for filming on a phone (every 500 ms, not every frame).
// HUD line 3 — frame JS over 5 s (sum of JS_PHASES, jsMs — the bisect bisect.js counts the same way), line 4 — the S.off switches.
const HUD_MS = 500;
const FRAMES = 4000;
const JS_WIN_MS = 5000;
const JS_PHASES = ["render", "placeLabels", "placeTip", "barTick", "pulses"];
const jsMs = (phases) => JS_PHASES.reduce((a, k) => a + (phases[k] ? phases[k].ms : 0), 0);
const P = new URLSearchParams(location.search).has("perf") ? make() : null;

function make() {
  const ring = new Array(FRAMES);
  let head = 0, len = 0, prev = 0, depth = 0;
  const add = (box, name, d) => { const e = box[name] || (box[name] = { ms: 0, calls: 0, max: 0 }); e.ms += d; e.calls++; if (d > e.max) e.max = d; return e; };
  const p = {
    phases: {}, events: {}, outer: 0, renderer: null,
    phase(name, fn) {
      const t = performance.now();
      try { return fn(); } finally { add(p.phases, name, performance.now() - t); }
    },
    event(name, fn) {
      const t = performance.now();
      depth++;
      try { return fn(); } finally {
        depth--;
        const d = performance.now() - t;
        performance.measure("os:ev:" + name, { start: t, duration: d });
        add(p.events, name, d);
        if (!depth) p.outer += d;
      }
    },
    frame(now) { // from frame() in gl.js, on every frame actually run
      if (prev) { ring[(head + len) % FRAMES] = [now, now - prev]; if (len < FRAMES) len++; else head = (head + 1) % FRAMES; }
      prev = now;
    },
    get frames() { return Array.from({ length: len }, (_, k) => ring[(head + k) % FRAMES]); },
    snapshot: () => ({ t: performance.now(), phases: p.phases, events: p.events, outer: p.outer, frames: p.frames, gl: gl(p.renderer), dom: {
      strip: document.getElementById("b-strip").childElementCount, nlabels: document.getElementById("nlabels").childElementCount } }),
    // fps — frames in the last second; max — the longest frame in 5 s; js — ms of JS_PHASES over 5 s (from snapshots every HUD_MS);
    // dom — P has no recalc or mutation counters; off() — the current set of switches (S.off, given by gl.js: perf depends on nobody)
    hud(off) {
      const el = document.createElement("div");
      el.id = "perf-hud";
      document.getElementById("stage").append(el);
      const js = []; // [t, jsMs] every HUD_MS; the first not older than JS_WIN_MS — the window base
      setInterval(() => {
        const now = performance.now(), g = gl(p.renderer), cur = jsMs(p.phases);
        if (js.length && cur < js[js.length - 1][1]) js.length = 0; // the probe's reset() zeroed the phases
        js.push([now, cur]);
        while (js.length > 1 && js[1][0] <= now - JS_WIN_MS) js.shift();
        const o = off();
        let fps = 0, max = 0;
        for (let k = len - 1; k >= 0; k--) {
          const [t, d] = ring[(head + k) % FRAMES];
          if (t < now - 5000) break;
          if (t >= now - 1000) fps++;
          if (d > max) max = d;
        }
        el.textContent = `fps ${fps} · max ${max.toFixed(0)} ms\nprog ${g ? g.programs : "—"} · geo ${g ? g.geometries : "—"} · chips ${document.getElementById("b-strip").childElementCount}\n`
          + `js ${(cur - js[0][1]).toFixed(0)} ms · dom —\noff: ${o.size ? [...o].join(",") : "—"}`;
      }, HUD_MS);
    },
    reset() {
      for (const name in p.events) performance.clearMeasures("os:ev:" + name);
      p.phases = {}; p.events = {}; p.outer = 0; head = len = 0;
    },
  };
  return p;
}

const gl = (r) => r && { programs: r.info.programs.length, geometries: r.info.memory.geometries, textures: r.info.memory.textures,
  calls: r.info.render.calls };

// wrapper: a frame phase / an event under a name; without ?perf — the same function
const ph = (name, fn) => (P ? (...a) => P.phase(name, () => fn(...a)) : fn);
const ev = (name, fn) => (P ? (...a) => P.event(name, () => fn(...a)) : fn);

export { P, ph, ev, jsMs };
