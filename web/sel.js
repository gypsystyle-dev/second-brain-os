// Selection state: the selected node S.sel, showing the selected leaf S.reveal, the focus in the shader,
// the selection color rainbow (class sel on .stage); FLY TO a node. DOM — only the class and the animation phase on .stage; bar.js
// redraws the bottom bar from the state (barTick), nobody calls it from here.
import { C } from "./config.js";
import { S } from "./state.js";
import { stage, nodePts, U, setDepth, updateHot, selPhase } from "./scene.js";
import { endTrans, flyTo, relayout, syncSpin } from "./views.js";
import { ev } from "./perf.js";

// select a node: focus in the shader; -1 — deselect.
// The selected leaf is shown on the graph (S.reveal), selecting another or deselecting hides it again; the transition — without the camera
const select = ev("select", function select(i) {
  S.sel = i;
  // the selection rainbow runs only while something is selected: class sel on .stage, phase locked to selColor on every set
  if ((i >= 0) !== stage.classList.contains("sel")) { if (i >= 0) selPhase(); stage.classList.toggle("sel", i >= 0); }
  const r = i >= 0 && S.leaf[i] ? i : -1;
  if (r !== S.reveal) { S.reveal = r; relayout(true); }
  if (!S.off.has("focus")) { // measurement switch: no shader focus and no setDepth
    const f = nodePts.geometry.attributes.focus;
    f.array.fill(0);
    if (i >= 0) { f.array[i] = 1; for (const l of S.nl[i]) { f.array[l.s] = 1; f.array[l.t] = 1; } }
    f.needsUpdate = true;
    U.uFocus.value = i >= 0 ? 1 : 0;
    setDepth(S.depthMix);
  }
  updateHot(); S.dirty = true;
  syncSpin(i >= 0 ? 0 : C.ORBIT_RESUME_MS); // selection — the cloud stops at once; deselection (deselect, Esc) — it spins again after a pause
});

const deselect = () => select(-1);
const flyNode = ev("flyNode", (i) => { if (S.trans) endTrans(S.trans); select(i); flyTo(i); });

export { select, deselect, flyNode };
