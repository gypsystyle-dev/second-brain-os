"""Test helpers: a small workspace in a temporary folder and its config."""
import json
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DEMO_CONFIG = REPO / "demo" / "brain.config.json"

LAYERS = {
    "core": {"glob": ["AGENTS.md", "*.md"], "kind": "file"},
    "skills": {"glob": ["skills/*/SKILL.md"], "kind": "skill"},
    "notes": {"glob": ["notes/**/*.md"], "kind": "memory"},
    "apps": {"glob": ["apps/*/**"], "kind": "file", "area": "folder"},
    "work": {"tasks": "TASKS.md", "glob": ["specs/*.md"], "kind": "run"},
    "private": {"dir": "private", "structure_only": True},
}


def w(path, text=""):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


def workspace(base, layers=None, **extra):
    """base/ws (files) and base/brain.config.json; returns the config path."""
    ws = base / "ws"
    w(ws / "AGENTS.md", "# Rules\n\nSee [[notes/alpha]] and [readme](README.md).\n")
    w(ws / "README.md", "# Readme\n")
    w(ws / "skills" / "brief" / "SKILL.md", "---\nname: brief\ndescription: Write a brief\n---\n\nUse [[beta]].\n")
    w(ws / "notes" / "alpha.md", "---\ndescription: First note\naliases: [Alpha Note]\n---\n\nLinks [[notes/deep/beta]], not [[notes/beta]].\n")
    w(ws / "notes" / "deep" / "beta.md", "# Beta\n")
    w(ws / "apps" / "one" / "README.md", "# One\n\n[[apps/one/plan]]\n")
    w(ws / "apps" / "one" / "plan.md", "# Plan\n")
    w(ws / "apps" / "two" / "src" / "main.py", "print('hi')\n")
    w(ws / "TASKS.md", "# Tasks\n\n- [ ] **First task** — do it, see [[notes/alpha]] ^first\n"
                         "- [x] **Old task** — done ^old\n- [ ] no anchor here\n")
    w(ws / "specs" / "001-start.md", "---\nstatus: queued\n---\n\n# Start\n")
    w(ws / "private" / "contracts" / "secret.md", "TOP SECRET CONTENT\n")
    w(ws / "private" / "id.pdf", "")
    w(ws / "node_modules" / "x" / "skip.md", "# skipped\n")
    cfg = {"name": "test", "root": "./ws", "port": 8899, "layers": layers or LAYERS, **extra}
    p = base / "brain.config.json"
    p.write_text(json.dumps(cfg), encoding="utf-8")
    return p
