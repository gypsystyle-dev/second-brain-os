#!/usr/bin/env python3
"""Side columns: today's and recent files, open tasks, skills — from the root in brain.config.json (read-only) to data/panels.json.

  python3 scripts/build_panels.py [--config brain.config.json] [--out data/panels.json] [--now 2026-11-03T22:00]

`--now` is local time for tests. Schema — docs/data-model.md -> panels.json. The ACTIVITY block of the page is not here:
it polls /api/activity (files changed in the last 15 minutes).
"""
import argparse
import datetime as dt
import sys
from collections import defaultdict
from pathlib import Path

from common import HERE, cards, dump_json, frontmatter, mtime
from config import load_or_exit

TODAY_MAX = 20
RECENT_DAYS = 14
RECENT_FILES = 8  # file names listed under one day


def iso(d):
    return d.replace(microsecond=0).isoformat()


def files(cfg):
    """(layer, kind, relpath, mtime datetime) of every non-private file node."""
    private = set(cfg.private_layers())
    for layer, kind, rel, _ in cfg.iter_nodes():
        if layer in private:
            continue
        t = mtime(cfg.abspath(rel))
        if t:
            yield layer, kind, rel, dt.datetime.fromtimestamp(t)


def build(cfg, now):
    rows = sorted(files(cfg), key=lambda r: (-r[3].timestamp(), r[2]))
    today = [{"id": rel, "label": Path(rel).name, "layer": layer, "time": t.strftime("%H:%M")}
             for layer, _, rel, t in rows if t.date() == now.date() and t <= now][:TODAY_MAX]
    start = now.date() - dt.timedelta(days=RECENT_DAYS - 1)
    days = defaultdict(list)
    for _, _, rel, t in rows:
        if start <= t.date() <= now.date():
            days[t.date()].append(rel)
    recent = [{"date": d.isoformat(), "count": len(ids), "files": [{"id": i, "label": Path(i).name} for i in ids[:RECENT_FILES]]}
              for d, ids in sorted(days.items(), reverse=True)]
    tasks = []
    for layer, rel in cfg.task_files():
        p = cfg.root / rel
        if p.is_file() and not cfg.is_private(rel):
            tasks += [{"id": f"tasks#{c.anchor}", "anchor": c.anchor, "title": c.title, "text": c.text[:120]}
                      for c in cards(p.read_text(encoding="utf-8", errors="replace")) if not c.done]
    skills = []
    for layer, kind, rel, _ in rows:
        if kind == "skill":
            fm = frontmatter(cfg.abspath(rel).read_text(encoding="utf-8", errors="replace"))[0]
            skills.append({"id": rel, "name": fm.get("name") or Path(rel).parent.name})
    skills.sort(key=lambda s: s["name"])
    return {"built": iso(now), "name": cfg.name, "today": today, "recent": recent, "tasks": tasks, "skills": skills}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--config", help="path to brain.config.json (default: $SBOS_CONFIG or ./brain.config.json)")
    p.add_argument("--out", default=str(HERE.parent / "data/panels.json"))
    p.add_argument("--now", help="local time YYYY-MM-DDTHH:MM (for tests)")
    a = p.parse_args(argv)
    cfg = load_or_exit(a.config)
    if not cfg.root.is_dir():
        sys.stderr.write(f"Second Brain OS: root {cfg.root_text!r} is not a folder\n")
        return 2
    now = dt.datetime.fromisoformat(a.now) if a.now else dt.datetime.now()
    data = build(cfg, now.replace(microsecond=0))
    dump_json(Path(a.out).expanduser(), data)
    print(f"today {len(data['today'])} · recent days {len(data['recent'])} · open tasks {len(data['tasks'])} · skills {len(data['skills'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
