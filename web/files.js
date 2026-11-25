// File viewer (OPEN) and search, the debug entry ?select; node selection — sel.js.
import { C, PRIVATE, $, el } from "./config.js";
import { S } from "./state.js";
import { flyTo } from "./views.js";
import { renderMd } from "./md.js";
import { dname } from "./labels.js";
import { select, flyNode } from "./sel.js";

// ---------- file viewer and search ----------
// .md — rendered (md.js), RAW — the raw text; non-markdown — monospace as it is
function openFile(n) {
  S.file = n; S.fileText = null; S.raw = false;
  $("v-name").textContent = n.label || n.id;
  $("v-path").textContent = n.path || n.id;
  showFile("…");
  $("viewer").hidden = false;
  if (PRIVATE.has(n.layer)) return showFile(C.PRIVATE_CLOSED); // structure only: the server has no text for it and never will
  fetch("/api/file?id=" + encodeURIComponent(n.id), { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (S.file !== n) return; // another file was opened while this one loaded
      S.fileText = d ? d.text : null;
      showFile("No text: the file is not text, larger than 200 KB, closed, or the map is out of date.");
    })
    .catch(() => { if (S.file === n) showFile("The server did not answer."); });
}

function showFile(msg) {
  const n = S.file, t = S.fileText, isMd = t != null && /\.md$/i.test(n.path || n.id), pretty = isMd && !S.raw;
  $("v-raw").hidden = !isMd; $("v-raw").classList.toggle("on", S.raw);
  $("v-md").hidden = !pretty; $("v-text").hidden = pretty;
  if (pretty) $("v-md").innerHTML = renderMd(t, n.id, S.byId); // safety lives in md.js: raw HTML is escaped, links are filtered
  else { $("v-md").textContent = ""; $("v-text").textContent = t ?? msg; }
  $("v-body").scrollTop = 0;
}

function closeFile() { $("viewer").hidden = true; $("viewer").style.transform = ""; }

function openSearch() {
  $("search").hidden = false;
  const q = $("q");
  q.placeholder = `SEARCH ${S.nodes.length} FILES ( / )`;
  q.focus(); q.select();
  search();
}

// close: clear the query and the list, focus back to the page (keys 1–5 work again)
function closeSearch() {
  $("search").hidden = true;
  $("q").value = ""; $("results").textContent = "";
  $("q").blur();
}

function search() {
  const s = $("q").value.trim().toLowerCase();
  const ul = $("results"); ul.textContent = "";
  if (!s) return;
  const hit = [];
  for (const n of S.nodes) {
    // by the label (alias) and by the file name — the better of the two ranks
    const rk = (t) => { t = (t || "").toLowerCase(); return !t ? 9 : t === s ? 0 : t.startsWith(s) ? 1 : t.includes(s) ? 2 : 9; };
    const best = Math.min(rk(n.alias), rk(n.label));
    const rank = best < 9 ? best
      : n.id.toLowerCase().includes(s) ? 3 : (n.note || "").toLowerCase().includes(s) ? 4 : -1;
    if (rank >= 0) hit.push([rank, -(n.degree || 0), n]);
  }
  hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  hit.slice(0, C.SEARCH_MAX).forEach(([, , n], k) => {
    const li = el("li", k === 0 ? "act" : ""), i = el("span", "", "●");
    li.dataset.id = n.id; i.style.color = n.c;
    const file = n.alias && n.alias !== n.label && n.label ? [el("span", "r-file", n.label)] : []; // the label, next to it dimmed — the file name if different
    li.append(i, dname(n), ...file, el("span", "r-id", n.id));
    li.onclick = () => choose(n);
    ul.append(li);
  });
}

function choose(n) {
  if (!n) return;
  closeSearch();
  flyNode(n.i);
}

// ---------- debug entry: ?view=<view>&select=<id>&open=1 (read-only) ----------
function debugEntry() {
  const qs = new URLSearchParams(location.search);
  const n = S.byId.get(qs.get("select"));
  if (!n) return;
  select(n.i);
  flyTo(n.i, 0);
  if (qs.get("open") === "1") openFile(n);
}

export { openFile, showFile, closeFile, openSearch, closeSearch, search, choose, debugEntry };
