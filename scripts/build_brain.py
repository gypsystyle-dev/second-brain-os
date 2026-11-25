#!/usr/bin/env python3
"""Workspace map: walks the root named in brain.config.json (read-only), writes data/brain.json, prints a summary.

  python3 scripts/build_brain.py [--config brain.config.json] [--out data/brain.json] [--no-layout]

Nodes come only from config.iter_nodes() (layers, globs, structure-only private folder); schema — docs/data-model.md.
Links: [[wikilinks]] and markdown links to files inside root, folder -> file in the private tree, task card -> file.
After writing --out the links layout is computed in node (scripts/layout_flat.mjs): x, y, z go into the nodes; no node
or it failed — "layout: skipped (…)", the file stays without positions. --no-layout skips this step.
"""
import argparse
import datetime as dt
import glob
import os
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import unquote

from common import HERE, cards, dump_json, frontmatter, mtime
from config import load_or_exit

MAX_SIZE = 1 << 20  # larger files become nodes without a note and without links
TEXT_EXT = {".md", ".py", ".sh", ".mjs", ".js", ".json", ".txt", ".yaml", ".yml", ".toml", ".css", ".html"}
WIKILINK = re.compile(r"\[\[([^\]\n]+?)\]\]")
MDLINK = re.compile(r"\[[^\]\n]*\]\(([^)\s]+)\)")


class Brain:
    def __init__(self, cfg):
        self.cfg, self.root = cfg, cfg.root
        self.nodes, self.texts = {}, {}  # id -> node; id -> text (markdown files, for links)
        self.links = set()
        self.private = set(cfg.private_layers())
        self.task_files = {rel for _, rel in cfg.task_files()}

    # ---------- nodes ----------

    def node(self, nid, kind, layer, area, label, path, note, changed, alias=None):
        if nid not in self.nodes:
            self.nodes[nid] = {"id": nid, "kind": kind, "label": label, "alias": alias, "area": area, "layer": layer,
                               "path": path, "note": note[:160], "changed": changed, "degree": 0}

    def collect(self):
        first = True
        for layer, kind, rel, area in self.cfg.iter_nodes():
            if first:
                kind, first = "root", False  # the first file of the first layer is the hub at the center
            p = self.cfg.abspath(rel)
            if layer in self.private:  # structure only: name and date, the file is never opened
                self.node(rel, kind, layer, area, p.name, rel, "", _day(p))
                continue
            note, alias = "", None
            if p.suffix in TEXT_EXT and (p.stat().st_size <= MAX_SIZE):
                text = p.read_text(encoding="utf-8", errors="replace")
                fm, body = frontmatter(text) if p.suffix == ".md" else ({}, text)
                note = fm.get("description") or _first_line(body)
                if kind == "run":
                    title = next((ln.lstrip("#").strip() for ln in body.splitlines() if ln.startswith("# ")), "")
                    note = " · ".join(x for x in (fm.get("status", ""), title) if x)
                alias = _alias(fm, text)
                if p.suffix == ".md" and rel not in self.task_files:
                    self.texts[rel] = text
            self.node(rel, kind, layer, area, p.name, rel, note, _day(p), alias)
        for layer, rel in self.cfg.task_files():
            self.cards(layer.name, rel)

    def cards(self, layer, rel):
        p = self.root / rel
        if not p.is_file():
            return
        changed = _day(p)
        for c in cards(p.read_text(encoding="utf-8", errors="replace")):
            nid = f"tasks#{c.anchor}"
            self.node(nid, "task", layer, layer, c.title or c.anchor, rel, ("done · " if c.done else "") + c.text, changed)
            self.link(nid, rel, "anchor")
            for m in WIKILINK.finditer(c.text):
                self.link(nid, self.wiki(m.group(1)), "wikilink")

    # ---------- links ----------

    def wiki(self, raw):
        """Node id for a [[wikilink]]: a path from root (with or without .md, a folder -> its README.md), else a unique
        file name anywhere in the map; None if nothing matches."""
        tgt = raw.split("|")[0].split("#")[0].strip().strip("/")
        if not tgt:
            return None
        for cand in (tgt, tgt + ".md", tgt + "/README.md"):
            if cand in self.nodes and self.nodes[cand]["layer"] not in self.private:
                return cand
        if "/" in tgt:
            return None
        stem = tgt[:-3] if tgt.endswith(".md") else tgt
        hits = [nid for nid, n in self.nodes.items()
                if n["kind"] not in ("task", "area") and n["layer"] not in self.private and Path(nid).stem.casefold() == stem.casefold()]
        return hits[0] if len(hits) == 1 else None  # an ambiguous name is not a link

    def link(self, s, t, typ):
        if t and s != t and s in self.nodes and t in self.nodes:
            self.links.add((s, t, typ))

    def parse(self):
        for s, text in self.texts.items():
            for m in WIKILINK.finditer(text):
                self.link(s, self.wiki(m.group(1)), "wikilink")
            for m in MDLINK.finditer(text):
                href = unquote(m.group(1)).split("#")[0]
                if not href or "://" in href or href.startswith(("/", "~", "mailto:")):
                    continue
                cand = self.cfg.resolve(Path(s).parent / href)
                rel = cand and cand.relative_to(self.root).as_posix()
                if rel in self.nodes and self.nodes[rel]["layer"] not in self.private:
                    self.link(s, rel, "mdlink")
        layer0 = self.cfg.layers[0].name
        for nid, n in list(self.nodes.items()):
            if n["kind"] == "area":
                continue
            if n["layer"] in self.private:  # the private tree: folder -> file; top level -> its area
                parent = Path(nid).parent.as_posix()
                if parent in self.nodes:
                    self.link(parent, nid, "parent")
                    continue
            a = f"area:{n['area']}"
            self.node(a, "area", layer0, n["area"], n["area"], "", "", "")
            self.link(nid, a, "parent")
        for s, t, typ in self.links:
            if typ != "parent":
                self.nodes[s]["degree"] += 1
                self.nodes[t]["degree"] += 1


def _alias(fm, text):
    """Graph label: the first item of the frontmatter `aliases` — `[A, B]`, a block `- A` or a plain string; else None."""
    v = fm.get("aliases", "").strip()
    if v.startswith("["):
        items = v.strip("[]").split(",")
    elif v.startswith("-"):  # block list: take the items from the header lines as they are
        lines = text.splitlines()
        i = next(k for k, ln in enumerate(lines) if ln.startswith("aliases:"))
        items = []
        for ln in lines[i + 1:]:
            m = re.match(r"\s*-(?:\s+(.*))?$", ln)  # "- A", also without indent; the closing "---" is not an item
            if not m:
                break
            items.append(m.group(1) or "")
    else:
        items = [v]
    items = [x.strip().strip("'\"").strip() for x in items]
    return next((x for x in items if x), None)


def _first_line(body):
    for ln in body.splitlines():
        ln = ln.strip()
        if ln.startswith("#!"):
            continue
        ln = ln.lstrip("#").strip().strip('"\'').strip()
        if ln:
            return ln
    return ""


def _day(p):
    t = mtime(p)
    return dt.date.fromtimestamp(t).isoformat() if t else ""


def find_node():
    """Path to node: $SBOS_NODE, PATH, then the usual places (launchd PATH has no ~/.local/bin or nvm). None if not found."""
    if os.environ.get("SBOS_NODE"):
        return os.environ["SBOS_NODE"]
    found = shutil.which("node")
    if found:
        return found
    for c in ("/opt/homebrew/bin/node", "/usr/local/bin/node", os.path.expanduser("~/.local/bin/node")):
        if os.access(c, os.X_OK):
            return c
    def ver(p):  # ~/.nvm/versions/node/v24.21.0/bin/node -> (24, 21, 0)
        return tuple(int(x) for x in re.findall(r"\d+", Path(p).parent.parent.name))
    nvm = sorted(glob.glob(os.path.expanduser("~/.nvm/versions/node/*/bin/node")), key=ver)
    return nvm[-1] if nvm else None


def layout(out):
    """Links layout in node on top of the written out; returns a line for the summary."""
    node = find_node()
    if not node:
        return "layout: skipped (node not found — the page will lay out the graph itself, slower)"
    try:
        p = subprocess.run([node, str(HERE / "layout_flat.mjs"), str(out)], capture_output=True, text=True, timeout=180)
    except (OSError, subprocess.TimeoutExpired) as e:
        return f"layout: skipped ({type(e).__name__}: {e})"
    if p.returncode:
        why = (p.stderr.strip().splitlines() or [f"exit {p.returncode}"])[0]
        return f"layout: skipped ({why})"
    return p.stdout.strip()


def build(cfg):
    b = Brain(cfg)
    b.collect()
    b.parse()
    return b, {"built": dt.datetime.now().replace(microsecond=0).isoformat(), "name": cfg.name, "root": cfg.root_shown,
               "layers": cfg.layer_names(), "private": cfg.private_layers(),
               "nodes": list(b.nodes.values()),
               "links": [{"s": s, "t": t, "type": typ} for s, t, typ in sorted(b.links)]}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--config", help="path to brain.config.json (default: $SBOS_CONFIG or ./brain.config.json)")
    p.add_argument("--out", default=str(HERE.parent / "data/brain.json"))
    p.add_argument("--no-layout", action="store_true", help="do not compute the links layout")
    a = p.parse_args(argv)
    cfg = load_or_exit(a.config)
    if not cfg.root.is_dir():
        sys.stderr.write(f"Second Brain OS: root {cfg.root_text!r} is not a folder\n")
        return 2

    b, data = build(cfg)
    nodes = [n for n in b.nodes.values() if n["kind"] != "area"]
    per = Counter(n["layer"] for n in nodes)
    lines = [f"nodes {len(b.nodes)} · links {len(b.links)}", ""]
    lines += [f"{name} — {per.get(name, 0)}" for name in cfg.layer_names()]
    out = Path(a.out).expanduser()
    dump_json(out, data)
    print("\n".join(lines))
    if not a.no_layout:
        print(layout(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
