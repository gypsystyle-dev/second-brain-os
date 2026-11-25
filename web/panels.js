// Side columns: data/panels.json (scripts/build_panels.py) — today's files, recent days, open tasks, skills; ACTIVITY — the
// files /api/activity reports (pulses.js hands them over). Clock, header (SYNC, the DATA · BRAIN stamp), re-read every 60 s.
import { C, $, el, fetchJSON } from "./config.js";
import { stored, store } from "./state.js";
// panels — the last data (null — none), brain — brain.built; fly(id), onData(p|null) — from the page
const P = { panels: null, brain: "", fly: () => {}, onData: () => {} };

export function startPanels(hooks) {
  Object.assign(P, hooks);
  tick();
  setInterval(tick, 1000);
  loadPanels();
  setInterval(loadPanels, C.PANELS_REFRESH_MS);
}

export function setBrain(built) { P.brain = built; stamp(); }

// ---------- columns: data/panels.json, display only ----------
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; // Date.getDay()
const pad = (x) => String(x).padStart(2, "0");
const ddmm = (s) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const NODATA = "no data — run build_panels.py";
const LISTS = ["p-today", "p-recent", "p-tasks", "p-skills"];
const plain = (t) => (t || "").replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, path, alias) => alias || path.split("/").pop()).replace(/\s+,/g, ",").trim();

function stamp() {
  const f = (s) => { const d = new Date(s); return !s || isNaN(d) ? "—" : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hhmm(d)}`; };
  $("stamp").textContent = `DATA ${f(P.panels && P.panels.built)} · BRAIN ${f(P.brain)}`;
}

// clock and date — once a second
function tick() {
  const d = new Date();
  $("t-clock").textContent = `${hhmm(d)}:${pad(d.getSeconds())}`;
  $("t-date").textContent = `${WD[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function loadPanels() {
  fetchJSON("/data/panels.json").then((p) => (p ? renderPanels(p) : noPanels()), () => noPanels());
}

function noPanels() {
  P.panels = null;
  LISTS.forEach((id) => { $(id).textContent = ""; $(id).append(el("p", "nodata", NODATA)); });
  $("n-count").textContent = "";
  $("st-sync").classList.remove("ok", "warn");
  stamp();
  P.onData(null);
  foldSections();
}

// a list item that flies to a map node: name, dim side text
function item(id, name, side, title) {
  const li = el("li", "go");
  li.append(el("span", "tx", name), el("span", "tag", side));
  li.title = title || id;
  li.onclick = () => P.fly(id);
  return li;
}

function renderPanels(p) {
  P.panels = p;
  $("st-core").classList.add("ok");
  // SYNC — green while panels.json is fresh (the rebuild job runs), amber when it is older than SYNC_HOURS
  const fresh = p.built && Date.now() - new Date(p.built) <= C.SYNC_HOURS * 36e5;
  $("st-sync").classList.toggle("ok", !!fresh);
  $("st-sync").classList.toggle("warn", !fresh);
  stamp();

  const today = $("p-today"); today.textContent = "";
  (p.today || []).forEach((x) => today.append(item(x.id, x.label, `${x.layer} · ${x.time}`)));

  const recent = $("p-recent"); recent.textContent = "";
  (p.recent || []).forEach((d) => {
    const li = el("li", "day");
    li.append(el("span", "d", ddmm(d.date)), el("span", "tx", d.files.map((f) => f.label).join(", ")), el("span", "tag", String(d.count)));
    li.title = `${d.count} files changed on ${d.date}`;
    recent.append(li);
  });

  const tasks = $("p-tasks"); tasks.textContent = "";
  $("n-count").textContent = (p.tasks || []).length;
  (p.tasks || []).forEach((x) => {
    const li = el("li");
    li.append(el("div", "tx", x.title || x.anchor));
    const txt = plain(x.text); // [[path/name]] -> name: the column shows words, not link syntax
    if (txt) li.append(el("div", "nx", txt));
    li.title = txt || x.title;
    li.onclick = () => P.fly(x.id);
    tasks.append(li);
  });

  const deck = $("p-skills"); deck.textContent = "";
  (p.skills || []).forEach((x) => {
    const b = el("button", "", x.name);
    b.title = x.id;
    b.onclick = () => P.fly(x.id); // display only, runs nothing
    deck.append(b);
  });
  P.onData(p); // column data — into S.panels (gl.js)
  foldSections();
}

// ACTIVITY: [{id, label, mtime}] — files of the map changed in the last 15 minutes (pulses.js, every poll of /api/activity)
export function setActivity(list) {
  const ul = $("p-activity"); ul.textContent = "";
  list.forEach((x) => ul.append(item(x.id, x.label, hhmm(new Date(x.mtime)), `${x.id} · ${x.mtime}`)));
  foldSections();
}

// ---------- folding the column blocks ----------
// a click on a heading folds/unfolds the block (remembered); an empty block is folded with a gray "empty" mark;
// new items appeared (more than last time) — the block unfolds by itself
const FOLD_KEY = "sbos-fold";
const foldPrev = {};
let foldSaved = {};
try { foldSaved = JSON.parse(stored(FOLD_KEY) || "{}"); } catch { /* a broken record — everything unfolded */ }
const saveFold = () => store(FOLD_KEY, JSON.stringify(foldSaved));

function foldSections() {
  document.querySelectorAll(".col.left section, .col.right section").forEach((sec) => {
    const h = sec.querySelector("h2");
    if (!h) return;
    const key = h.firstChild ? h.firstChild.textContent.trim() : "";
    if (!key || key === "TODAY") return;
    const body = [...sec.children].filter((c) => c !== h);
    const items = body.reduce((n, c) => n + [...c.children].filter((x) => !x.classList.contains("nodata")).length, 0);
    let mark = h.querySelector(".h-empty");
    if (!mark) { mark = el("span", "h-empty", "empty"); h.append(mark); }
    mark.hidden = items > 0;
    sec.classList.toggle("empty", items === 0);
    if (!h.dataset.fold) {
      h.dataset.fold = "1";
      h.onclick = () => {
        const open = sec.classList.contains("folded");
        sec.classList.toggle("folded", !open);
        foldSaved[key] = !open; saveFold();
      };
    }
    if (items === 0) sec.classList.add("folded");
    else if (foldPrev[key] != null && items > foldPrev[key]) { sec.classList.remove("folded"); foldSaved[key] = false; saveFold(); }
    else sec.classList.toggle("folded", !!foldSaved[key]);
    foldPrev[key] = items;
  });
}
