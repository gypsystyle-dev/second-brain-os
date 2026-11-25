// three.js: renderer, scene, cameras and OrbitControls, bloom, shaders and materials, scene objects (nodes, links, highlight of
// the focus links), orbit depth, hover. The only writer of camera, nodePts and the rest.
import * as THREE from "./vendor/three/build/three.module.js";
import { OrbitControls } from "./vendor/three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "./vendor/three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/three/examples/jsm/postprocessing/OutputPass.js";
import { C, RM, SHAPE, KIND_SHAPE, $ } from "./config.js";
import { S, visible } from "./state.js";
import { ev } from "./perf.js";

// ---------- renderer, scene, cameras ----------
const canvas = $("graph"), stage = $("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(C.BG); // not setClearColor: it caches the color in sRGB, and we draw into the composer's linear buffer
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -10000, 10000);
ortho.position.set(0, 0, 1000);
const persp = new THREE.PerspectiveCamera(C.ORBIT_FOV, 1, 1, 100000);
let camera = ortho;

const flatCtl = new OrbitControls(ortho, canvas);
Object.assign(flatCtl, { enableRotate: false, screenSpacePanning: true, zoomToCursor: true, enableDamping: true, dampingFactor: 0.12 });
flatCtl.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
flatCtl.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
const orbitCtl = new OrbitControls(persp, canvas);
Object.assign(orbitCtl, { enableDamping: true, dampingFactor: 0.06, rotateSpeed: 0.6, autoRotateSpeed: C.ORBIT_AUTO, enabled: false });
[flatCtl, orbitCtl].forEach((c) => c.addEventListener("change", () => { S.dirty = true; }));

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }); // MSAA — thin links without stair steps
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), ...C.BLOOM);
composer.addPass(renderPass);
// a "shadow" around the graph on selection: the two coarsest bloom levels (1/16 and 1/32 of the buffer) stretch
// over the whole canvas as a stepped rectangular halo; once the graph is dimmed the halo shows as a shadow. Their share is off.
bloomPass.bloomTintColors[3].setScalar(0); bloomPass.bloomTintColors[4].setScalar(0);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// shared uniforms: time, buffer height/2 (world size to pixels), minimum size, orbit depth
const U = {
  uTime: { value: 0 }, uHalfH: { value: 1 }, uMinPx: { value: C.MIN_PX }, uDpr: { value: 1 },
  uDepth: { value: 0 }, uCamDist: { value: 1 }, uR: { value: 1 }, uFocus: { value: 0 }, uDim: { value: C.A_DIM },
  uIso: { value: 0 },
};

// ---------- shaders ----------
// point diameter in buffer pixels: world diameter × P[1][1] × H/2 / w — the same for ortho (w = 1) and perspective
// shortcut: point size is capped by the GPU's ALIASED_POINT_SIZE_RANGE — at strong zoom big nodes stop growing; if it matters — nodes as instanced quads
const PX = `
  float pxSize(float worldD, vec4 clip) { return worldD * projectionMatrix[1][1] * uHalfH / clip.w; }
  float depthK(vec4 clip) { return clamp((clip.w - (uCamDist - uR)) / (2.0 * uR), 0.0, 1.0) * uDepth; }`;
const PAD = "1.45"; // the point square is larger than the node: a diamond (1.3 r), a ring (1.1 r) and the soft edge fit
// nodes, links, pulses and waves write depth but do not test it themselves (AlwaysDepth — order and blending as before);
// only the planet ocean reads depth, it is drawn after them; without the ocean nobody reads it
const DEPTH = { depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth };

const nodeMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, ...DEPTH, blending: THREE.NormalBlending,
  vertexShader: `
    uniform float uTime, uHalfH, uMinPx, uDpr, uDepth, uCamDist, uR, uFocus, uDim, uIso;
    attribute vec3 color; attribute float size, scale, phase, shape, focus, iso;
    varying vec3 vColor; varying float vAlpha, vShape, vPx;
    ${PX}
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = max(pxSize(2.0 * size * scale * ${PAD}, gl_Position), uMinPx * uDpr * ${PAD});
      gl_PointSize = px;
      vPx = px / (2.0 * ${PAD});                       // pixels per unit of node radius
      float period = ${C.BREATH_S[0].toFixed(1)} + ${(C.BREATH_S[1] - C.BREATH_S[0]).toFixed(1)} * fract(phase * 7.13);
      float breath = 1.0 + ${C.BREATH.toFixed(3)} * sin(uTime * 6.2831853 / period + phase);
      // scale -> 0 hides a node (hidden leaves); other nodes have scale ≥ 0.3 — multiplier 1
      // shortcut: alpha is tied to scale; if a scale < 0.125 is needed in another view — a separate visibility attribute
      vAlpha = ${C.A_NODE.toFixed(2)} * breath * mix(1.0, uDim, uFocus * (1.0 - focus)) * (1.0 - 0.62 * depthK(gl_Position))
             * mix(1.0, ${C.A_ISO.toFixed(2)}, uIso * (1.0 - iso)) * clamp(scale * 8.0, 0.0, 1.0);
      vColor = color; vShape = shape;
    }`,
  fragmentShader: `
    varying vec3 vColor; varying float vAlpha, vShape, vPx;
    float fillA(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }
    float sdHex(vec2 p, float r) { // iq, vertex up: axes swapped
      const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
      p = abs(p.yx); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
      p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y);
    }
    void main() {
      vec2 p = (gl_PointCoord - 0.5) * 2.0 * ${PAD};
      float aa = 0.75 / max(vPx, 0.3);                  // soft edge ~1.5 px
      float l = length(p), a = 0.0;
      int s = int(vShape + 0.5);
      if (s == 0) a = fillA(l - 1.0, aa);
      else if (s == 1) a = fillA((abs(p.x) + abs(p.y) - 1.3) * 0.7071, aa);
      else if (s == 2) a = max(fillA(abs(l - 1.1) - max(0.15, 0.5 / vPx), aa), fillA(l - 0.35, aa));
      else if (s == 3) a = fillA(max(abs(p.x), abs(p.y)) - 1.0, aa);
      else if (s == 4) { float d = sdHex(p, 0.866); a = max(0.35 * fillA(d, aa), fillA(abs(d) - 0.75 / vPx, aa)); }
      else { a = max(max(0.3 * fillA(l - 1.0, aa), fillA(abs(l - 1.0) - 0.7 / vPx, aa)), fillA(l - 0.35, aa)); }
      if (a < 0.004) discard;
      gl_FragColor = vec4(vColor, vAlpha * a);
    }`,
});

// pulses and waves: a point with a size in pixels and its own alpha
const dotMat = (frag) => new THREE.ShaderMaterial({
  uniforms: U, transparent: true, ...DEPTH, blending: THREE.AdditiveBlending,
  vertexShader: `
    uniform float uDpr, uHalfH, uDepth, uCamDist, uR;
    attribute vec3 color; attribute float px, alpha;
    varying vec3 vColor; varying float vAlpha, vPx;
    ${PX}
    void main() {
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = px * uDpr; vPx = px * uDpr;
      vColor = color; vAlpha = alpha * (1.0 - 0.55 * depthK(gl_Position));
    }`,
  fragmentShader: `varying vec3 vColor; varying float vAlpha, vPx;\n${frag}`,
});
// pulse head: the core closer to white, a gaussian halo
const pulseMat = dotMat(`void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-r * r * 5.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.45 * a), vAlpha * a);
}`);
// a wave at an active node: a thin ring at the edge of the square
const waveMat = dotMat(`void main() {
  float r = length(gl_PointCoord - 0.5) * vPx;      // distance from the center in pixels
  float a = 1.0 - smoothstep(0.5, 1.7, abs(r - vPx * 0.5 + 2.0)); // ring ~1.5 px
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.35), vAlpha * a);
}`);
// stars: dim points on the far sphere, visible only in orbit (uDepth)
const starMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    uniform float uDpr, uDepth, uTime; attribute float px, alpha, phase; varying float vAlpha;
    void main() {
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = px * uDpr;
      vAlpha = alpha * uDepth * (0.8 + 0.2 * sin(uTime * 0.6 + phase));
    }`,
  fragmentShader: `varying float vAlpha; void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; float a = 1.0 - smoothstep(0.3, 1.0, r);
    if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.75, 0.82, 1.0), vAlpha * a); }`,
});
const linkMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: C.LINK_ALPHA,
  blending: THREE.AdditiveBlending, ...DEPTH });
// isolation in the background link shader: attribute iso (the link touches the highlighted ones) and a shared uIso
linkMat.onBeforeCompile = (sh) => {
  sh.uniforms.uIso = U.uIso;
  sh.vertexShader = "attribute float iso;\nvarying float vIso;\n" + sh.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n  vIso = iso;");
  sh.fragmentShader = "uniform float uIso;\nvarying float vIso;\n" + sh.fragmentShader.replace("#include <color_fragment>",
    `#include <color_fragment>\n  diffuseColor.a *= mix(1.0, ${C.A_ISO.toFixed(2)}, uIso * (1.0 - vIso));`);
};
const hotMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: C.LINK_ALPHA_HI,
  ...DEPTH, fog: false });

// sky in flat views: points straight in screen coordinates — they stay put when the graph pans and zooms,
// fade on the way to orbit, which has its own 3D sky
const skyMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    uniform float uDpr, uDepth, uTime; attribute float px, alpha, phase; varying float vAlpha;
    void main() {
      // slow drift around the screen, like the sky rotation in orbit; coordinates wrap — the stars never run out
      vec2 p = position.xy * 0.5 + 0.5 + vec2(uTime * ${C.SKY_DRIFT[0].toFixed(4)}, uTime * ${C.SKY_DRIFT[1].toFixed(4)}) * (0.6 + 0.8 * fract(phase * 7.13));
      gl_Position = vec4(fract(p) * 2.0 - 1.0, 0.0, 1.0);
      gl_PointSize = px * uDpr;
      vAlpha = alpha * (1.0 - uDepth) * (0.8 + 0.2 * sin(uTime * 0.6 + phase));
    }`,
  fragmentShader: `varying float vAlpha; void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; float a = 1.0 - smoothstep(0.3, 1.0, r);
    if (a < 0.01) discard; gl_FragColor = vec4(vec3(1.0), vAlpha * a); }`,
});
let nodePts, linkSeg, hotSeg, pulsePts, wavePts, starPts, skyPts, fog;
// planet ocean: a dark translucent sphere a little smaller than S.R (scale — layouts.js layoutPlanet), drawn last with the
// depth test: where a near-side point or line is in front of it, it does not paint; the far side and the chords through the
// planet are under it, dimmed. Visible only in orbit; brightness k in [0, 1] — setOcean (views.js, transition)
const ocean = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshBasicMaterial({ color: C.OCEAN.color,
  transparent: true, opacity: 0, depthWrite: false, fog: false }));
ocean.visible = false;
const oceanK = () => (ocean.visible ? ocean.material.opacity / C.OCEAN.alpha : 0);
function setOcean(k) { ocean.visible = k > 0; ocean.material.opacity = C.OCEAN.alpha * k; }
// capacity of the hotSeg buffer in vertices: (largest degree + 7 · largest number of links of one pair) · SEGV —
// what updateHot writes in the worst case (all focus links + 7 copies of each link to the candidate); computed by build, recreated when it grows
let HOT_CAP = 0;
const guides = new THREE.Group(); // guides of flat views — rebuilt per view and size
const SEGV = C.CHORD_SEG * 2;      // vertices per link in the links buffer
const geo = (attrs) => {
  const g = new THREE.BufferGeometry();
  for (const [k, [arr, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(arr, n));
  return g;
};

// ---------- scene objects ----------
// nodes and links — anew for every map (init and reload): the old ones are removed from the scene, geometries freed
// (materials are shared module constants, the new objects take them); the rest — once
function build() {
  for (const o of [nodePts, linkSeg]) if (o) { scene.remove(o); o.geometry.dispose(); }
  const N = S.nodes.length, M = S.links.length;
  const col = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N),
        shape = new Float32Array(N), focus = new Float32Array(N);
  S.nodes.forEach((n, i) => {
    col.set([n.col.r, n.col.g, n.col.b], i * 3);
    size[i] = n.r; phase[i] = Math.random() * Math.PI * 2;
    shape[i] = SHAPE[KIND_SHAPE[n.kind] || "circle"];
  });
  nodePts = new THREE.Points(geo({ position: [S.pos, 3], color: [col, 3], size: [size, 1], scale: [S.scl, 1], phase: [phase, 1],
    shape: [shape, 1], focus: [focus, 1], iso: [new Float32Array(N), 1] }), nodeMat);

  // links: CHORD_SEG segments per link (a straight line or a circle chord), color of the source area
  linkSeg = new THREE.LineSegments(geo({ position: [new Float32Array(M * SEGV * 3), 3], color: [new Float32Array(M * SEGV * 3), 3],
    iso: [new Float32Array(M * SEGV), 1] }), linkMat);
  linkMask(S.view);
  if (!hotSeg) once();
  // the hot links buffer — with room for this map; on reload — anew only if it is too small (the only dispose of hotSeg)
  let deg = 0, mult = 1;
  const pair = new Map();
  for (const ls of S.nl) if (ls.length > deg) deg = ls.length;
  for (const l of S.links) {
    const k = l.s < l.t ? l.s * N + l.t : l.t * N + l.s, c = (pair.get(k) || 0) + 1;
    pair.set(k, c); if (c > mult) mult = c;
  }
  const cap = (deg + OFF.length * mult) * SEGV;
  if (cap > HOT_CAP) {
    hotSeg.geometry.dispose();
    hotSeg.geometry = geo({ position: [new Float32Array(cap * 3), 3], color: [new Float32Array(cap * 3), 3] });
    hotSeg.geometry.setDrawRange(0, 0);
    HOT_CAP = cap;
  }
  [skyPts, starPts, guides, linkSeg, hotSeg, nodePts, wavePts, pulsePts, ocean].forEach((o, i) => { o.renderOrder = i; o.frustumCulled = false; scene.add(o); });
  syncPositions();
}

// pulses, waves, focus link highlight, stars and sky — independent of the map
function once() {
  // build sets the geometry with room (HOT_CAP); hotSeg is always visible, without a selection — an empty range: the hotMat program
  // is compiled in the first frame, not on the first selection
  hotSeg = new THREE.LineSegments(new THREE.BufferGeometry(), hotMat);
  hotSeg.userData.hi = { from: 0, to: 0 }; // vertices of the copies of the line to the candidate (tintHot)
  fog = new THREE.Fog(0x000000, 1, 2); // one per page; near/far — per frame in gl.js

  const P = C.PULSES * (1 + C.PULSE_TAIL);
  pulsePts = new THREE.Points(geo({ position: [new Float32Array(P * 3), 3], color: [new Float32Array(P * 3), 3],
    px: [new Float32Array(P), 1], alpha: [new Float32Array(P), 1] }), pulseMat);
  wavePts = new THREE.Points(new THREE.BufferGeometry(), waveMat);

  // stars — evenly over the far sphere
  const sp = new Float32Array(C.STARS * 3), spx = new Float32Array(C.STARS), sa = new Float32Array(C.STARS), sph = new Float32Array(C.STARS);
  for (let i = 0; i < C.STARS; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(S.R * C.STAR_R * (0.85 + Math.random() * 0.3));
    sp.set([v.x, v.y, v.z], i * 3);
    spx[i] = 0.8 + Math.pow(Math.random(), 3) * 1.6; sa[i] = 0.12 + Math.pow(Math.random(), 2) * 0.45; sph[i] = Math.random() * 6.28;
  }
  starPts = new THREE.Points(geo({ position: [sp, 3], px: [spx, 1], alpha: [sa, 1], phase: [sph, 1] }), starMat);
  const K = C.SKY_STARS, kp = new Float32Array(K * 3), kpx = new Float32Array(K), ka = new Float32Array(K), kph = new Float32Array(K);
  for (let i = 0; i < K; i++) {
    kp.set([Math.random() * 2 - 1, Math.random() * 2 - 1, 0], i * 3);
    kpx[i] = 0.8 + Math.pow(Math.random(), 3) * 1.4; ka[i] = 0.10 + Math.pow(Math.random(), 2) * 0.40; kph[i] = Math.random() * 6.28;
  }
  skyPts = new THREE.Points(geo({ position: [kp, 3], px: [kpx, 1], alpha: [ka, 1], phase: [kph, 1] }), skyMat);
}

// link a -> b as segments of a quadratic Bezier; the control point — from the middle toward the center by S.curve (0 — straight, 1 — circle chord)
function chord(arr, o, P, a, b) {
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2], m = (1 - S.curve) / 2;
  const cx = (ax + bx) * m, cy = (ay + by) * m, cz = (az + bz) * m;
  let px = ax, py = ay, pz = az;
  for (let j = 1; j <= C.CHORD_SEG; j++) {
    const u = j / C.CHORD_SEG, v = 1 - u, w0 = v * v, w1 = 2 * v * u, w2 = u * u;
    const x = w0 * ax + w1 * cx + w2 * bx, y = w0 * ay + w1 * cy + w2 * by, z = w0 * az + w1 * cz + w2 * bz;
    arr[o++] = px; arr[o++] = py; arr[o++] = pz; arr[o++] = x; arr[o++] = y; arr[o++] = z;
    px = x; py = y; pz = z;
  }
  return o;
}

// link color of a view: in rings the parent links of area nodes are off (there are too many);
// a link to a hidden leaf — off
function linkMask(v) {
  const a = linkSeg.geometry.attributes.color, arr = a.array;
  for (const l of S.links) {
    const c = S.nodes[l.s].col, k = (v === "rings" && l.hidden) || !visible(l.s, v) || !visible(l.t, v) ? 0 : 1;
    for (let j = 0, o = l.k * SEGV * 3; j < SEGV; j++, o += 3) { arr[o] = c.r * k; arr[o + 1] = c.g * k; arr[o + 2] = c.b * k; }
  }
  a.needsUpdate = true;
}

// node positions -> node and link buffers (on load and on every transition frame)
function syncPositions() {
  S.syncN++; // counter for the probe
  nodePts.geometry.attributes.position.needsUpdate = true;
  nodePts.geometry.attributes.scale.needsUpdate = true;
  const lp = linkSeg.geometry.attributes.position.array;
  for (const l of S.links) chord(lp, l.k * SEGV * 3, S.pos, l.s, l.t);
  linkSeg.geometry.attributes.position.needsUpdate = true;
  nodePts.geometry.computeBoundingSphere(); // Raycaster culls by it first
  updateHot();
}

function useCamera(cam) {
  camera = cam; renderPass.camera = cam;
  flatCtl.enabled = cam === ortho && !S.trans; orbitCtl.enabled = cam === persp && !S.trans;
  scene.fog = cam === persp ? fog : null; // in links and orbit far links fade to black (additive blending); null <-> fog switches the linkMat program
}

// 0 — a flat view, 1 — a 3D view (links, orbit): node depth, stars, background link brightness
const setDepth = ev("setDepth", function setDepth(k) {
  S.depthMix = k; U.uDepth.value = k; starPts.visible = k > 0; skyPts.visible = k < 1;
  // nodes: in flat views — normal blending (dense areas clusters and rings burned out to white additively);
  // in orbit — additive, it does not depend on the order of far and near
  nodeMat.blending = k > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;
  linkMat.opacity = (S.sel >= 0 ? C.LINK_ALPHA_DIM : C.LINK_ALPHA) * S.linkK; // orbit is dimmer — LINK_K.orbit
});

// world size of one CSS pixel at the camera target
const worldPx = () => (camera === ortho ? 1 / ortho.zoom : 2 * U.uCamDist.value * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2) / S.h);
// world point v (Vector3, clobbered) -> screen [x, y, z]: canvas CSS pixels, z > 1 — behind the camera; the array is shared — read at once
const _SP = [0, 0, 0], _TV = new THREE.Vector3();
function screenPx(v) {
  v.project(camera);
  _SP[0] = (v.x + 1) / 2 * S.w; _SP[1] = (1 - v.y) / 2 * S.h; _SP[2] = v.z;
  return _SP;
}
const toScreen = (i) => screenPx(_TV.fromArray(S.pos, i * 3)); // node i -> screen [x, y, z]

function setHover(i) {
  if (i === S.hover) return;
  S.hover = i; canvas.classList.toggle("hover", i >= 0); canvas.classList.toggle("grab", i >= 0 && S.view === "links");
  updateHot(); S.dirty = true;
}

// links of the hovered/selected node — a second LineSegments, normal blending, color of the neighbor's area;
// the arrow candidate — links of the selected node, the line to the candidate in the selection color (tintHot), plus 6 copies on top
// shifted by ±1 px along the world axes: thicker and brighter (WebGL draws 1 px lines). Hovering another node — its links, as before
const OFF = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// One buffer per map (HOT_CAP, build): we write into its arrays and draw the first n vertices (no new geometry per call)
const updateHot = ev("updateHot", function updateHot() {
  if (S.off.has("hot")) return; // measurement switch: applyOff hid hotSeg
  const f = S.hover >= 0 && S.hover !== S.cand ? S.hover : S.sel, g = hotSeg.geometry;
  if (f < 0) { g.setDrawRange(0, 0); hotSeg.userData.hi = { from: 0, to: 0 }; return; }
  const ls = S.nl[f].filter((l) => visible(l.s) && visible(l.t));
  const hi = f === S.sel && S.cand >= 0 ? ls.filter((l) => (l.s === f ? l.t : l.s) === S.cand) : [];
  const all = [...ls.map((l) => [l, S.nodes[l.s === f ? l.t : l.s].col, OFF[0]]), ...hi.flatMap((l) => OFF.map((d) => [l, SEL_STATIC, d]))];
  const pa = g.attributes.position, ca = g.attributes.color, pos = pa.array, col = ca.array, wp = worldPx(), n = all.length * SEGV;
  all.forEach(([l, c, d], k) => {
    chord(pos, k * SEGV * 3, S.pos, l.s, l.t);
    for (let j = 0, o = k * SEGV * 3; j < SEGV; j++, o += 3) {
      col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      pos[o] += d[0] * wp; pos[o + 1] += d[1] * wp; pos[o + 2] += d[2] * wp;
    }
  });
  // only what was written goes to the GPU, not the whole reserve; a range of length 0 would mean "to the end of the buffer" to WebGL2
  if (n) { pa.addUpdateRange(0, n * 3); pa.needsUpdate = true; ca.addUpdateRange(0, n * 3); ca.needsUpdate = true; }
  g.setDrawRange(0, n);
  hotSeg.userData.hi = { from: ls.length * SEGV, to: n };
  tintHot(performance.now());
});

// selection color: a hue rainbow with period C.SEL_PERIOD_MS from page load (now — rAF/performance time,
// the same phase as CSS --sel in style.css); with prefers-reduced-motion or motion off — the static C.SEL_STATIC.
// HSL — in sRGB, as in CSS (three's working space is linear)
const SEL_STATIC = new THREE.Color(C.SEL_STATIC), _sel = new THREE.Color();
const selLive = () => S.motion && !RM;
// phase of the CSS rainbow: the selhue animation is on the consumers (style.css), its delay — var(--sel-delay);
// a negative delay puts an animation starting now on the same phase as selColor(performance.now()). On .stage — when
// the sel class is set and when motion is turned on (shared by everyone starting together); el — a consumer whose animation starts later
// (a new .cur in the bar strip, the candidate label): it gets its own, otherwise it lags by the time since selection. Call before the start
const selPhase = (el = stage) => { el.style.setProperty("--sel-delay", `-${Math.round(performance.now() % C.SEL_PERIOD_MS)}ms`); };
const selColor = (now) => (selLive() ? _sel.setHSL((now / C.SEL_PERIOD_MS) % 1, 0.95, 0.66, THREE.SRGBColorSpace) : SEL_STATIC);
// the only writer of the selection color in the scene: recolor the copies of the line to the candidate (vertices hotSeg.userData.hi);
// per frame — from gl.js, only while the rainbow is live and the line exists; updateHot sets the static color once
function tintHot(now) {
  const { from, to } = hotSeg.userData.hi, a = hotSeg.geometry.attributes.color, c = selColor(now);
  for (let o = from * 3; o < to * 3; o += 3) { a.array[o] = c.r; a.array[o + 1] = c.g; a.array[o + 2] = c.b; }
  if (to > from) { a.addUpdateRange(from * 3, (to - from) * 3); a.needsUpdate = true; } // a buffer with room — only the line copies go to the GPU
}

export { THREE, canvas, stage, renderer, scene, ortho, persp, camera, flatCtl, orbitCtl, composer, bloomPass, U, linkMat, nodePts, ocean, oceanK, setOcean, linkSeg, pulsePts, wavePts, guides, geo, SEGV, build, linkMask, syncPositions, useCamera, setDepth, worldPx, screenPx, toScreen, setHover, updateHot, hotSeg, selLive, selColor, selPhase, tintHot };
