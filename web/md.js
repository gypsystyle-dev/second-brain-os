// markdown -> safe HTML for OPEN (marked 12.0.2, GFM). Raw HTML from files is never executed — html tokens
// are printed as escaped text; links — only http(s), relative (by the map) and #; images are not loaded.
// [[target|label]], [[target]] and [text](path) — by the rules of scripts/build_brain.py among the map nodes: found — a node link
// (data-id), not found — gray text. The header (frontmatter) — separately, as a "key — value" table.
import { Marked } from "./vendor/marked/marked.esm.js";

// escaping without doubling: marked text is already escaped (&lt;), raw text in <pre>/<script> ("inRawBlock") is not
const esc = (s) => String(s).replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// ---------- resolving links by the map ----------
let stemsFor = null, stems = null; // file name without .md (casefold) -> [id]; cached for the current map
function byStem(byId, name) {
  if (stemsFor !== byId) {
    stems = new Map(); stemsFor = byId;
    for (const id of byId.keys()) {
      if (id.startsWith("~") || !id.endsWith(".md")) continue; // as build_brain: only .md files
      const k = id.slice(id.lastIndexOf("/") + 1, -3).toLowerCase();
      (stems.get(k) || stems.set(k, []).get(k)).push(id);
    }
  }
  const hits = stems.get(name.toLowerCase()) || [];
  return hits.length === 1 ? hits[0] : null; // an ambiguous name is not a link
}

function wikiTarget(byId, inner) {
  let t = inner.split("|")[0].split("#")[0].replace(/\\+$/, "").trim();
  if (!t) return null;
  if (t.includes("/")) return [t, t + ".md", t + "/README.md"].find((x) => byId.has(x)) || null; // as build_brain.wiki
  return byStem(byId, t.endsWith(".md") ? t.slice(0, -3) : t);
}

// a relative path from the folder of the source file (as MDLINK in build_brain)
function relTarget(byId, srcId, href) {
  let p;
  try { p = decodeURIComponent(href.split("#")[0]); } catch { return null; }
  if (!p) return null;
  const out = srcId.includes("/") ? srcId.slice(0, srcId.lastIndexOf("/")).split("/") : [];
  for (const seg of p.split("/")) {
    if (seg === "..") { if (!out.length || out[out.length - 1] === "~") return null; out.pop(); }
    else if (seg && seg !== ".") out.push(seg);
  }
  const id = out.join("/");
  return byId.has(id) ? id : null;
}

const nodeLink = (id, html) => `<a class="md-node" data-id="${esc(id)}" href="#" title="${esc(id)}">${html}</a>`;
const miss = (html) => `<span class="md-miss">${html}</span>`;

// ---------- header ----------
// shortcut: YAML parsing only for flat "key: value", "[a, b]" and "- x" lists; nested maps — as a string as is.
export function splitFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { fm: null, body: text };
  const fm = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w.-]+):\s*(.*)$/.exec(line), item = /^\s+-\s+(.*)$/.exec(line) || /^-\s+(.*)$/.exec(line);
    if (kv) fm.push([kv[1], kv[2].trim()]);
    else if (item && fm.length) {
      const last = fm[fm.length - 1];
      last[1] = Array.isArray(last[1]) ? last[1] : last[1] ? [last[1]] : [];
      last[1].push(item[1].trim());
    } else if (line.trim() && fm.length && !Array.isArray(fm[fm.length - 1][1])) fm[fm.length - 1][1] += " " + line.trim();
  }
  const unq = (s) => s.replace(/^(["'])(.*)\1$/, "$2");
  for (const kv of fm) {
    if (typeof kv[1] === "string" && /^\[.*\]$/.test(kv[1])) kv[1] = kv[1].slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean);
    kv[1] = Array.isArray(kv[1]) ? kv[1].map(unq) : unq(kv[1]);
  }
  return { fm, body: text.slice(m[0].length) };
}

function fmTable(fm) {
  const rows = fm.map(([k, v]) => {
    const val = Array.isArray(v)
      ? v.map((x) => `<span class="${k === "tags" ? "md-tag" : "md-chip"}">${k === "tags" ? "#" : ""}${esc(x)}</span>`).join(" ")
      : /^https?:\/\//.test(v) ? v.split(/\s+·\s+/).map((u) => (/^https?:\/\/\S+$/.test(u) ? `<a href="${esc(encodeURI(u))}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>` : esc(u))).join(" · ")
      : esc(v);
    return `<tr><th>${esc(k)}</th><td>${val}</td></tr>`;
  });
  return `<table class="md-fm">${rows.join("")}</table>`;
}

// ---------- marked ----------
// marked 12 renderer — positional arguments; state (map, source) — for the time of one render
let cur = null;
const md = new Marked({ gfm: true, breaks: true }); // breaks — as Obsidian by default: a line break is visible
md.use({
  extensions: [{
    name: "wikilink", level: "inline",
    start: (src) => { const i = src.search(/!?\[\[/); return i < 0 ? undefined : i; },
    tokenizer(src) {
      const m = /^!?\[\[([^\]\n]+?)\]\]/.exec(src);
      if (m) return { type: "wikilink", raw: m[0], inner: m[1] };
    },
    renderer(t) {
      const label = esc(t.inner.includes("|") ? t.inner.slice(t.inner.indexOf("|") + 1).trim() : t.inner.replace(/\\+$/, "").trim());
      const id = wikiTarget(cur.byId, t.inner);
      return id ? nodeLink(id, label) : miss(label);
    },
  }],
  renderer: {
    html: (html, block) => (block ? `<p class="md-raw">${esc(html.trimEnd())}</p>` : esc(html)),
    text: (text) => esc(text),
    link(href, title, text) {
      const t = title ? ` title="${esc(title)}"` : "";
      if (/^https?:\/\//i.test(href)) {
        let u; try { u = encodeURI(href).replace(/%25/g, "%"); } catch { return text; }
        return `<a href="${esc(u)}"${t} target="_blank" rel="noopener noreferrer">${text}</a>`;
      }
      if (href.startsWith("#")) return `<a href="${esc(href)}"${t}>${text}</a>`;
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//") || href.startsWith("\\")) return text; // javascript:, data:, mailto: — as text
      const id = relTarget(cur.byId, cur.src, href);
      return id ? nodeLink(id, text) : miss(text);
    },
    image: (href, title, text) => `<span class="md-img">[image: ${esc(text)}]</span>`,
    table: (header, body) => `<div class="md-tw"><table><thead>${header}</thead><tbody>${body}</tbody></table></div>`,
  },
});

// file text -> document HTML (header as a table + body); byId — Map id -> map node, srcId — id of the opened file
export function renderMd(text, srcId, byId) {
  const { fm, body } = splitFrontmatter(text);
  cur = { byId, src: srcId };
  try { return (fm && fm.length ? fmTable(fm) : "") + md.parse(body); } finally { cur = null; }
}
