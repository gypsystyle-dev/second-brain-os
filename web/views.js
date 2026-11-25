// Camera and views: canvas size, fit, transitions between views, FLY TO, auto-rotation of links and orbit (syncSpin)
import { C, VIEWS, DEEP, ease, easeOut, clamp01, PHONE, $ } from "./config.js";
import { S, visible } from "./state.js";
import { THREE, stage, renderer, composer, ortho, persp, camera, flatCtl, orbitCtl, U, linkMat, nodePts, guides,
  linkMask, syncPositions, useCamera, setDepth, setHover, oceanK, setOcean } from "./scene.js";
import { lblBox, showView } from "./labels.js";
import { computeLayouts, drop } from "./layouts.js";
import { ev } from "./perf.js";
import { barTick } from "./bar.js";

// auto-rotation of links and orbit: one rule and the only writer of orbitCtl.autoRotate — it spins only while
// motion is on, the view is 3D, there is no transition or flight and nothing is selected. delayMs > 0 — stop now, the rule — after delayMs
let resumeTimer = 0;
function syncSpin(delayMs = 0) {
  clearTimeout(resumeTimer);
  if (delayMs > 0) { orbitCtl.autoRotate = false; resumeTimer = setTimeout(() => syncSpin(), delayMs); return; }
  orbitCtl.autoRotate = S.motion && DEEP.includes(S.view) && !S.trans && !S.fly && S.sel < 0;
}
// a camera gesture (and dragging a node — layouts.js grab/drop): stop, resume ORBIT_RESUME_MS after the end
orbitCtl.addEventListener("start", () => syncSpin(C.ORBIT_RESUME_MS));
orbitCtl.addEventListener("end", () => syncSpin(C.ORBIT_RESUME_MS));

// ---------- size ----------
function resize() {
  const r = stage.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
  if (!r.width || !r.height) return; // the Graph tab is hidden (phone) — keep the size, do not recompute the layouts
  if (nodePts && w === S.w && h === S.h) return; // ResizeObserver and the full button both call it; the first RO call changes nothing
  S.w = w; S.h = h;
  renderer.setSize(S.w, S.h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(S.w, S.h);
  Object.assign(ortho, { left: -S.w / 2, right: S.w / 2, top: S.h / 2, bottom: -S.h / 2 });
  ortho.updateProjectionMatrix();
  persp.aspect = S.w / S.h; persp.updateProjectionMatrix();
  U.uHalfH.value = S.h * renderer.getPixelRatio() / 2;
  U.uDpr.value = renderer.getPixelRatio();
  if (!nodePts) return;
  // size-dependent layouts are recomputed and refitted; during a transition — new targets of the same transition
  computeLayouts();
  if (S.trans) { const T = S.trans; T.to = S.lay[T.v].pos; T.s1 = S.lay[T.v].scl; T.cam1 = viewCam(T.v); return; }
  S.fly = null;
  S.pos.set(S.lay[S.view].pos); S.scl.set(S.lay[S.view].scl);
  syncPositions(); showView(); fit();
}

// ---------- camera ----------
// visible height (world) to fit a w×h rectangle with padding
const fitH = (bw, bh) => Math.max(bh, bw * S.h / S.w) / C.FIT;
// the links cloud: center of the box and radius — the node farthest from the center
const cloud = () => {
  const b = new THREE.Box3().setFromArray(S.flat), c = b.getCenter(new THREE.Vector3());
  let r = 0;
  for (let i = 0; i < S.flat.length; i += 3) r = Math.max(r, Math.hypot(S.flat[i] - c.x, S.flat[i + 1] - c.y, S.flat[i + 2] - c.z));
  return { c, r };
};
// a flat view: the meta.bounds box with FIT_PAD padding
function flatBounds(v) {
  const [x0, y0, x1, y1] = S.lay[v].meta.bounds;
  const k = Math.min((S.w - 2 * C.FIT_PAD) / (x1 - x0 || 1), (S.h - 2 * C.FIT_PAD) / (y1 - y0 || 1));
  return { c: new THREE.Vector3((x0 + x1) / 2, -(y0 + y1) / 2, 0), H: S.h / k };
}
const orbitDir = () => new THREE.Vector3(0, Math.sin(C.ORBIT_TILT), Math.cos(C.ORBIT_TILT));
// final camera state of a view
function viewCam(v) {
  if (v === "orbit") return { target: new THREE.Vector3(), dir: orbitDir(), H: fitH(2 * S.R, 2 * S.R), fov: C.ORBIT_FOV };
  if (v === "links") { const { c, r } = cloud(); return { target: c, dir: orbitDir(), H: fitH(2 * r, 2 * r), fov: C.ORBIT_FOV }; }
  const b = flatBounds(v);
  return { target: b.c, dir: new THREE.Vector3(0, 0, 1), H: b.H, fov: C.FOV_FLAT };
}

// camera state for a transition: target, direction to the camera, visible height in the target plane, field of view
function camState() {
  if (camera === ortho) {
    return { target: flatCtl.target.clone(), dir: new THREE.Vector3(0, 0, 1), H: (ortho.top - ortho.bottom) / ortho.zoom, fov: C.FOV_FLAT };
  }
  const off = persp.position.clone().sub(orbitCtl.target), d = off.length();
  return { target: orbitCtl.target.clone(), dir: off.normalize(), H: 2 * d * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2), fov: persp.fov };
}

// perspective camera from a state: at fov ≈ 1° the picture matches the orthographic one — the camera switches without a jump
function applyPersp(st) {
  const d = st.H / 2 / Math.tan(THREE.MathUtils.degToRad(st.fov) / 2);
  persp.fov = st.fov;
  persp.position.copy(st.target).addScaledVector(st.dir, d);
  persp.near = 1; persp.far = d + S.R * C.STAR_R * 1.3; // depth is not tested — precision does not matter
  persp.up.set(0, 1, 0); persp.lookAt(st.target); persp.updateProjectionMatrix();
  orbitCtl.target.copy(st.target); // camState reads the target from here: a transition started in the middle of another starts without a jump
  U.uCamDist.value = d;
}

function lerpState(a, b, t) {
  const q = new THREE.Quaternion().setFromUnitVectors(a.dir, b.dir);
  return {
    target: a.target.clone().lerp(b.target, t),
    dir: a.dir.clone().applyQuaternion(new THREE.Quaternion().slerp(q, t)),
    H: a.H * Math.pow(b.H / a.H, t),
    fov: a.fov + (b.fov - a.fov) * t,
  };
}

function setFlatCam(c, H) {
  ortho.zoom = S.h / H;
  flatCtl.minZoom = ortho.zoom * C.ZOOM_RANGE[0]; flatCtl.maxZoom = ortho.zoom * C.ZOOM_RANGE[1];
  ortho.position.set(c.x, c.y, 1000); flatCtl.target.set(c.x, c.y, 0);
  ortho.updateProjectionMatrix(); flatCtl.update();
}

// camera of a 3D view (links, orbit): fit from direction dir, target — the view center
function setOrbitCam(dir = orbitDir()) {
  const st = { ...viewCam(S.view), dir };
  applyPersp(st);
  const d = persp.position.distanceTo(st.target);
  orbitCtl.minDistance = d * 0.25; orbitCtl.maxDistance = d * 2.5;
  orbitCtl.update();
}

function fit() {
  if (!DEEP.includes(S.view)) { const b = flatBounds(S.view); setFlatCam(b.c, b.H); }
  else if (camera === persp) setOrbitCam(persp.position.clone().sub(orbitCtl.target).normalize());
  else { useCamera(persp); setDepth(1); setOrbitCam(); syncSpin(); } // on load: links straight in 3D
  S.dirty = true;
}

// ---------- views and transitions ----------
// any view -> any: node positions and scale — easeInOutCubic 900 ms; between flat views — the same ortho camera (target and zoom
// are interpolated); between a flat and a 3D view (links, orbit) — a dolly zoom; links <-> orbit — perspective all the way;
// circle chords and background link visibility flow together with the positions.
// A new view during a transition — a new transition from what is on screen now (positions, camera, depth)
function setView(v, ms = C.TRANS_MS) {
  if (!VIEWS.includes(v) || v === S.view) return;
  S.fly = null; drop();
  document.querySelectorAll(".view").forEach((el) => {
    el.classList.toggle("on", el.dataset.view === v); el.classList.toggle("off", el.dataset.view !== v);
  });
  const qs = new URLSearchParams(location.search); qs.set("view", v); history.replaceState(null, "", "?" + qs);
  trans(v, ms);
}

// transition to the layout of view v (setView, a leaves rule change — relayout); keep — the camera
// is not touched (showing one leaf): only positions move, the camera and gestures stay as they were, FLY TO is allowed
function trans(v, ms, keep = false) {
  const L = S.lay[v];
  const T = { v, from: S.pos.slice(), to: L.pos, s0: S.scl.slice(), s1: L.scl, c0: S.curve, c1: v === "circle" ? 1 : 0,
    l0: S.linkK, l1: C.LINK_K[v] ?? 1, o0: oceanK(), o1: v === "orbit" ? 1 : 0, toDeep: DEEP.includes(v), fromDeep: camera === persp, d0: S.depthMix,
    cam0: camState(), cam1: keep ? null : viewCam(v), t0: performance.now(), ms, masked: false, keep };
  S.view = v;
  countHidden();
  guides.visible = false; lblBox.hidden = true;
  if (ms <= 0 || !S.motion) return endTrans(T); // motion is off (and by default with prefers-reduced-motion) — at once
  S.trans = T;
  if (keep) return;
  flatCtl.enabled = orbitCtl.enabled = false; syncSpin();
  setHover(-1);
}

// the leaves rule changed (the leaves button / L — keep = false, the camera refits the view; showing a leaf on
// selection — keep = true): layouts again and a transition to them, as between views
const relayout = ev("relayout", function relayout(keep = false) {
  computeLayouts();
  S.pulses.length = 0; // pulses to hidden nodes
  if (S.trans) { // a transition is running — new targets of the same transition, as in resize
    const T = S.trans; T.to = S.lay[T.v].pos; T.s1 = S.lay[T.v].scl; T.masked = false;
    if (!T.keep && !keep) T.cam1 = viewCam(T.v);
    return countHidden();
  }
  trans(S.view, C.TRANS_MS, keep);
});

// "H hidden" in the counters line: nodes hidden by the leaves rule now (0 — leaves on); the bar draws it
function countHidden() {
  let h = 0;
  for (let i = 0; i < S.nodes.length; i++) if (!visible(i)) h++;
  S.hidden = h;
}

// a transition step: positions — the whole span; perspective — at the end (-> 3D) or at the start (3D ->), flat and 3D <-> 3D —
// the whole span
function stepTrans(now) {
  const T = S.trans, u = clamp01((now - T.t0) / T.ms), e = ease(u);
  for (let i = 0; i < S.pos.length; i++) S.pos[i] = T.from[i] + (T.to[i] - T.from[i]) * e;
  for (let i = 0; i < S.scl.length; i++) S.scl[i] = T.s0[i] + (T.s1[i] - T.s0[i]) * e;
  S.curve = T.c0 + (T.c1 - T.c0) * e; S.linkK = T.l0 + (T.l1 - T.l0) * e;
  setOcean(T.o0 + (T.o1 - T.o0) * u); // the planet ocean fades in and out over the transition, by u
  if (!T.masked && u >= 0.5) { linkMask(T.v); T.masked = true; } // links are dimmed in the middle — the mask change is invisible
  if (T.keep) setDepth(S.depthMix); // the camera stands (or FLY TO flies); setDepth — link brightness again under the dimming below
  else if (T.toDeep && T.fromDeep) {
    applyPersp(lerpState(T.cam0, T.cam1, e));
    setDepth(T.d0 + (1 - T.d0) * e);
  } else if (T.toDeep || T.fromDeep) {
    const cu = T.toDeep ? clamp01((u - C.CAM_SPLIT) / (1 - C.CAM_SPLIT)) : clamp01(u / (1 - C.CAM_SPLIT));
    if (cu > 0 && camera === ortho) useCamera(persp);
    if (camera === persp) applyPersp(lerpState(T.cam0, T.cam1, ease(cu)));
    setDepth(T.toDeep ? T.d0 + (1 - T.d0) * ease(cu) : T.d0 * (1 - ease(cu)));
  } else {
    const st = lerpState(T.cam0, T.cam1, e);
    setFlatCam(st.target, st.H);
    setDepth(0);
  }
  linkMat.opacity *= 1 - 0.85 * Math.sin(Math.PI * u); // links converge mid-way — without this a white blot
  syncPositions();
  if (u >= 1) endTrans(T);
}

function endTrans(T) {
  S.trans = null;
  S.pos.set(T.to); S.scl.set(T.s1); S.curve = T.c1; S.linkK = T.l1;
  setOcean(T.o1);
  linkMask(T.v);
  // the same camera; link brightness — by S.linkK. A flight to a leaf (700 ms) ends before the transition (900 ms),
  // useCamera in stepFly turned the gestures off because of S.trans — turn them on here. syncSpin is not called: a keep transition only comes
  // from select, and it already set the rule (selection — stop; deselection — the ORBIT_RESUME_MS timer, a call without a pause would cut it)
  if (T.keep) { setDepth(S.depthMix); if (!S.fly) useCamera(camera); }
  else if (T.toDeep) { useCamera(persp); setOrbitCam(T.cam1.dir); setDepth(1); syncSpin(); }
  else { useCamera(ortho); setFlatCam(T.cam1.target, T.cam1.H); setDepth(0); }
  syncPositions();
  showView();
  S.dirty = true;
}

// ---------- FLY TO: camera flight to a node in FLY_MS (curves and take-over — startFly) ----------
// the bottom of the canvas taken by the strip: strip height + STRIP_LIFT when something is selected, else 0. The height
// depends on the selection, and the selection may have changed in this very call (flyNode from rest) — redraw the bar (and the #b-nav panel in .bar for freeArea)
// from the state first (barTick without changes does nothing)
function barH() {
  barTick();
  return S.sel >= 0 ? $("b-strip").offsetHeight + C.STRIP_LIFT : 0;
}
// flat views — center and zoom of the ortho camera (zoom at least FLY_ZOOM, the node in the middle of the canvas above the bottom bar);
// links and orbit — the view turns to the node (node in front, between the camera and the view center) while zooming in; during
// the flight camera gestures are off
function flyTo(i, ms = C.FLY_MS) {
  if (i < 0 || (S.trans && !S.trans.keep)) return;
  // showing a leaf — a transition without the camera: fly to where the node will be at the end
  const p = new THREE.Vector3().fromArray(S.trans ? S.trans.to : S.pos, i * 3), cam0 = camState();
  let cam1;
  if (camera === ortho) {
    const k = Math.max(ortho.zoom, C.FLY_ZOOM), dy = barH() / 2 / k;
    cam1 = { target: new THREE.Vector3(p.x, p.y - dy, 0), dir: cam0.dir, H: S.h / k, fov: cam0.fov };
  } else cam1 = { ...fitAround(i), fov: cam0.fov };
  startFly(cam0, cam1, ms);
  syncSpin(); // no spinning while flying
  if (ms <= 0) stepFly(Infinity);
}

// start of a flight (flyTo, framePair). From rest — ease (accelerate and brake); taking over a running one (S.fly alive, u < 1) —
// easeOut from the current point so the camera does not stop, in ms·max(0.6, 1 − 0.5·previous u); u — share of time elapsed,
// stepFly writes it. On take-over t0 is the time of the previous frame S.last (the camera has been at cam0 since): the rAF stamp of the next frame can be
// earlier than performance.now(), then u = 0 and a frame without movement — a stop in the middle of paging
function startFly(cam0, cam1, ms) {
  const prev = S.fly, cut = !!prev && prev.u < 1;
  S.fly = { cam0, cam1, t0: cut ? S.last : performance.now(), ms: cut ? ms * Math.max(0.6, 1 - prev.u * 0.5) : ms,
    ease: cut ? easeOut : ease, u: 0 };
}

// flight in 3D: the camera looks at node i, the sphere "node + visible neighbors" (radius — to the farthest neighbor)
// with padding FLY_PAD fits the free part F of the canvas (above the bottom bar, full width), the node in the
// center of F. Direction — from the view center to the node. Positions — the same as flyTo (during a transition — the final ones)
// the free part F of the canvas (canvas px: x, y — top left corner, w, h — size): above the bottom bar, full width;
// shared by fitAround and framePair
function freeArea() {
  const F = { x: 0, y: 0, w: S.w, h: S.h - barH() };
  if (PHONE.matches) { // on a phone the row of views and buttons .bar lies over the canvas — F is below it
    const top = Math.max(0, document.querySelector(".bar").getBoundingClientRect().bottom - stage.getBoundingClientRect().top);
    F.y = top; F.h -= top;
  }
  return F;
}

const fitAround = ev("fitAround", function fitAround(i) {
  const src = S.trans ? S.trans.to : S.pos, p = new THREE.Vector3().fromArray(src, i * 3), q = new THREE.Vector3();
  let r = 0;
  for (const j of S.adj[i]) if (visible(j)) r = Math.max(r, q.fromArray(src, j * 3).distanceTo(p));
  const F = freeArea();
  const vc = viewCam(S.view), v = p.clone().sub(vc.target);
  const dir = v.lengthSq() > 1e-6 ? v.normalize() : camState().dir; // the node in the view center — keep the camera direction
  dir.y = Math.max(-0.95, Math.min(0.95, dir.y)); dir.normalize();  // at the pole lookAt with up = Y degenerates
  // frame diameter (world): the sphere with padding, at least FLY_MIN_K and at most 1.2 view heights (otherwise in orbit neighbors on the other
  // side of the sphere push the camera beyond the whole view); world per px is the same on both axes (H / S.h) — fit the shorter side of F
  const H = Math.min(Math.max(2 * r * C.FLY_PAD, vc.H * C.FLY_MIN_K), vc.H * 1.2) * S.h / Math.min(F.h, F.w);
  // camera axes when looking along −dir with up = Y (as lookAt in applyPersp); the center of F — at ox, oy from the canvas center (world)
  const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
  const ox = (F.x + F.w / 2 - S.w / 2) * H / S.h, oy = -(F.y + F.h / 2 - S.h / 2) * H / S.h;
  return { target: p.addScaledVector(right, -ox).addScaledVector(up, -oy), dir, H };
});

// candidate change (called by nav.setCand): the selected a and the candidate b — in the free part F of the canvas with padding PAIR_PAD, as
// large as the pair allows, but the frame is at least half the neighborhood frame / the FLY_ZOOM approach zoom and at most the neighborhood frame /
// the view. Only shift and scale, direction and field of view stay (no rotation); a running flight restarts from the current state
// (by take-over, easeOut — no stop when paging quickly)
function framePair(a, b, ms = C.PAIR_MS) {
  if (a < 0 || b < 0 || (S.trans && !S.trans.keep)) return;
  const src = S.trans ? S.trans.to : S.pos, pa = new THREE.Vector3().fromArray(src, a * 3), pb = new THREE.Vector3().fromArray(src, b * 3);
  const F = freeArea(), cam0 = camState(), m = pa.clone().add(pb).multiplyScalar(0.5), d = pb.clone().sub(pa);
  const flat = camera === ortho;
  // camera axes — as in fitAround; in flat views — world x, y
  const right = flat ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(cam0.dir).normalize();
  const up = flat ? new THREE.Vector3(0, 1, 0) : cam0.dir.clone().cross(right);
  const ex = Math.abs(d.dot(right)), ey = Math.abs(d.dot(up));
  const Hfit = Math.max(ey * S.h / Math.max(1, F.h - 2 * C.PAIR_PAD), ex * S.h / Math.max(1, F.w - 2 * C.PAIR_PAD), 1e-6);
  const [lo, hi] = flat ? [S.h / C.FLY_ZOOM, flatBounds(S.view).H] : (() => { const nb = fitAround(a).H; return [nb * C.PAIR_MIN_K, nb * 1.1]; })();
  const H = Math.min(Math.max(Hfit, lo), hi);
  const ox = (F.x + F.w / 2 - S.w / 2) * H / S.h, oy = -(F.y + F.h / 2 - S.h / 2) * H / S.h;
  const target = m.addScaledVector(right, -ox).addScaledVector(up, -oy);
  if (flat) target.z = 0;
  startFly(cam0, { target, dir: cam0.dir, H, fov: cam0.fov }, ms);
  syncSpin(); // no spinning while flying
}

// target, view rotation and scale — one curve S.fly.ease over the whole time
function stepFly(now) {
  const F = S.fly, u = clamp01((now - F.t0) / F.ms);
  F.u = u; // the next start recognizes a take-over by it
  if (camera === ortho) {
    const st = lerpState(F.cam0, F.cam1, F.ease(u));
    ortho.zoom = S.h / st.H; ortho.position.set(st.target.x, st.target.y, 1000); flatCtl.target.set(st.target.x, st.target.y, 0);
    ortho.updateProjectionMatrix();
  } else applyPersp(lerpState(F.cam0, F.cam1, F.ease(u))); // the OrbitControls target comes from here too
  flatCtl.enabled = orbitCtl.enabled = u >= 1;
  if (u >= 1) {
    S.fly = null;
    useCamera(camera);
    if (camera === persp) { // zoom limits — from the new distance, as in setOrbitCam, same target
      const d = persp.position.distanceTo(orbitCtl.target);
      orbitCtl.minDistance = d * 0.25; orbitCtl.maxDistance = d * 2.5;
    }
    (camera === ortho ? flatCtl : orbitCtl).update();
    if (camera === persp) syncSpin(C.ORBIT_RESUME_MS);
  }
  S.dirty = true;
}

export { resize, fit, setView, stepTrans, endTrans, flyTo, framePair, stepFly, relayout, countHidden, syncSpin };
