// Pulses along links and the agent pulse: waves at active nodes, the /api/activity poll, RUNNER in the header.
// A new map build (the built field of the answer) — brain.json again and reload from gl.js.
// d3 is global.
import { C, ease, clamp01, rnd, $, fetchJSON } from "./config.js";
import { S, out, visible } from "./state.js";
import { THREE, ortho, persp, camera, U, pulsePts, wavePts } from "./scene.js";
import { say } from "./hint.js";
import { setActivity as showActivity } from "./panels.js";

// ---------- pulses ----------
function pickByDegree() { return S.degNodes[d3.bisectRight(S.degCum, Math.random() * S.degCum[S.degCum.length - 1])] ?? S.degNodes[0]; }
function pickActive() {
  let x = Math.random() * d3.sum(S.activeList, ([, w]) => 0.2 + w);
  for (const [i, w] of S.activeList) { x -= 0.2 + w; if (x <= 0) return i; }
  return S.activeList[0][0];
}

// a new pulse: at the focus — along its links and faster; otherwise half — from active nodes, the rest — by degree
function spawnPulse(now, f) {
  let a, k = 1;
  if (f >= 0) { a = f; k = C.PULSE_FOCUS_K; }
  else if (S.activeList.length && Math.random() < C.ACTIVE_PULSE_SHARE) a = pickActive();
  else if (S.degNodes.length) a = pickByDegree();
  else return null;
  if (f < 0 && out(S.nodes[a])) return null;
  // hidden leaves — no pulses
  const ls = S.nl[a].filter((l) => !(S.view === "rings" && l.hidden) && visible(l.s) && visible(l.t));
  if (!ls.length) return null;
  const l = ls[Math.floor(Math.random() * ls.length)];
  // arc side — constant per link (by a hash of the end ids)
  let h = 0; for (const ch of S.nodes[l.s].id + S.nodes[l.t].id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return { a, b: l.s === a ? l.t : l.s, t0: now, dur: rnd(C.PULSE_MS) * k, px: rnd(C.PULSE_PX), side: h & 1 ? 1 : -1 };
}

const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _K = new THREE.Vector3(), _Q = new THREE.Vector3();
// quadratic Bezier a -> b, the control point is offset from the middle by PULSE_ARC of the length:
// in a plane — perpendicular to the link, on the sphere — outward from the center (an arc above the surface); in circle — a chord through the center
function bezier(p, q, out) {
  const P = S.pos;
  _A.fromArray(P, p.a * 3); _B.fromArray(P, p.b * 3);
  const len = _A.distanceTo(_B) || 1;
  _K.addVectors(_A, _B).multiplyScalar(0.5 * (1 - S.curve));
  const off = len * C.PULSE_ARC;
  _Q.set(-(_B.y - _A.y), _B.x - _A.x, 0).normalize().multiplyScalar(off * p.side * (1 - S.depthMix) * (1 - S.curve));
  _K.add(_Q);
  if (S.depthMix > 0) { _Q.copy(_K); if (_Q.lengthSq() < 1e-6) _Q.set(0, 1, 0); _K.addScaledVector(_Q.normalize(), off * S.depthMix); }
  const m = 1 - q;
  out[0] = m * m * _A.x + 2 * m * q * _K.x + q * q * _B.x;
  out[1] = m * m * _A.y + 2 * m * q * _K.y + q * q * _B.y;
  out[2] = m * m * _A.z + 2 * m * q * _K.z + q * q * _B.z;
}

function pulses(now) {
  if (S.off.has("pulses")) return; // measurement switch: applyOff hid the points, buffers are not written
  const f = S.sel >= 0 ? S.sel : S.hover;
  if (f !== S.pulseFocus) { S.pulses.length = 0; S.pulseFocus = f; }
  const want = f >= 0 ? Math.min(C.PULSES, S.nl[f].length * 2) : C.PULSES;
  for (let i = 0; i < S.pulses.length; i++) {
    if (now - S.pulses[i].t0 >= S.pulses[i].dur) { const q = spawnPulse(now, f); if (q) S.pulses[i] = q; else S.pulses.splice(i--, 1); }
  }
  // start scattered so they do not march in step
  while (S.pulses.length < want) { const q = spawnPulse(now - Math.random() * C.PULSE_MS[0], f); if (!q) break; S.pulses.push(q); }
  const g = pulsePts.geometry.attributes, pos = g.position.array, col = g.color.array, px = g.px.array, al = g.alpha.array;
  const T = 1 + C.PULSE_TAIL, xyz = [0, 0, 0];
  al.fill(0);
  S.pulses.forEach((p, i) => {
    const u = (now - p.t0) / p.dur, c = S.nodes[p.a].col;
    for (let j = 0; j < T; j++) {
      const uj = u - j * C.PULSE_TAIL_STEP;
      if (uj < 0 || uj > 1) continue;
      bezier(p, ease(uj), xyz);
      const o = i * T + j, fade = 1 - j / T;
      pos.set(xyz, o * 3); col.set([c.r, c.g, c.b], o * 3);
      px[o] = p.px * (0.35 + 0.65 * fade);
      al[o] = clamp01(u / 0.1) * clamp01((1 - u) / 0.12) * fade * fade; // flashes up, fades at the target; the tail is dimmer
    }
  });
  for (const k of ["position", "color", "px", "alpha"]) g[k].needsUpdate = true;
  pulsePts.visible = true;
}

// ---------- agent pulse: waves at active nodes ----------
function waves() {
  const list = S.activeList;
  const g = wavePts.geometry;
  if (!list.length) { wavePts.visible = false; return; }
  wavePts.visible = true;
  const n = list.length * 2;
  if (!g.attributes.position || g.attributes.position.count !== n) {
    for (const [k, w] of [["position", 3], ["color", 3], ["px", 1], ["alpha", 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * w), w));
  }
  const a = g.attributes;
  // ring size — from the node diameter on screen + WAVE_PX growth per period; two rings half a period apart
  const k = persp === camera ? persp.projectionMatrix.elements[5] * S.h / 2 / U.uCamDist.value : ortho.zoom;
  list.forEach(([i, fresh], j) => {
    const nd = S.nodes[i], base = Math.max(C.MIN_PX, nd.r * 2 * k) + 4;
    for (let r = 0; r < 2; r++) {
      const o = j * 2 + r, t = (S.time / C.WAVE_S + r * 0.5) % 1, e = 1 - Math.pow(1 - t, 3); // easeOutCubic
      a.position.array.set(S.pos.subarray(i * 3, i * 3 + 3), o * 3);
      a.color.array.set([nd.col.r, nd.col.g, nd.col.b], o * 3);
      a.px.array[o] = base + C.WAVE_PX * e;
      a.alpha.array[o] = !visible(i) ? 0 : 0.9 * (1 - e) * (0.4 + 0.6 * fresh); // hidden leaves — no waves
    }
  });
  for (const key of ["position", "color", "px", "alpha"]) a[key].needsUpdate = true;
}

// reload(brain) -> node count: rebuild the graph on a new map (gl.js)
function startActivity(reload) {
  const fake = new URLSearchParams(location.search).get("fakeActive");
  if (fake != null) {
    const now = new Date().toISOString();
    setActivity({ now, active: fake.split(",").filter(Boolean).map((id) => ({ id, mtime: now })) });
    return;
  }
  const load = () => fetchJSON("/api/activity").then((d) => { setActivity(d); if (d) fresh(d, reload); }, () => setActivity(null));
  load();
  setInterval(load, C.ACTIVITY_POLL_MS);
}

// a new map build: the first answer — remember built; it changed — re-read brain.json and rebuild the graph. The camera is flying,
// a view transition runs or a button/finger is held — wait for the next poll (built is not remembered — nothing is lost)
let built = null, busy = false;
function fresh(d, reload) {
  if (d.built == null || busy) return;
  if (built === null) { built = d.built; return; }
  if (d.built === built || S.fly || S.trans || S.drag || S.ptrs.size) return;
  busy = true;
  fetchJSON("/data/brain.json", { required: true })
    .then((brain) => {
      built = d.built;
      const n = reload(brain);
      setActivity(d); // active nodes — by the ids of the new map
      say(`map updated · ${n} nodes`);
    })
    .catch((e) => console.warn(e.message))
    .finally(() => { busy = false; });
}

function setActivity(d) {
  S.active = new Map();
  const now = d ? Date.parse(d.now) : 0;
  let first = null;
  for (const a of (d && d.active) || []) {
    const n = S.byId.get(a.id); // a new file that is not in the map is not shown
    if (!n) continue;
    S.active.set(n.i, clamp01(1 - (now - Date.parse(a.mtime)) / 1000 / C.ACTIVE_WINDOW_S));
    if (!first) first = n;
  }
  S.activeList = [...S.active];
  showActivity(((d && d.active) || []).filter((a) => S.byId.has(a.id)).map((a) => ({ ...a, label: S.byId.get(a.id).label })));
  $("st-runner").classList.toggle("ok", !!first);
  $("st-runner").classList.toggle("live", !!first);
  $("st-runner-l").textContent = first ? `RUNNER · ${first.area}` : "RUNNER";
  S.dirty = true;
}

export { pulses, waves, startActivity };
