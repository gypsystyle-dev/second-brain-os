#!/usr/bin/env python3
"""Install helpers: check the setup, install or remove the launchd job that rebuilds data/.

  python3 scripts/install.py --check [--config P]
  python3 scripts/install.py --launchd [--dry-run] [--config P]   copy the plist to ~/Library/LaunchAgents, print the load command
  python3 scripts/install.py --uninstall [--dry-run]              print the unload command, remove the plist

launchctl itself is never called: the commands are printed for you to run.
"""
import argparse
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(HERE))
from build_brain import find_node  # noqa: E402
from config import ConfigError, config_path, load  # noqa: E402

LABEL = "com.second-brain-os.build"
TEMPLATE = REPO / "launchd" / f"{LABEL}.plist"


def check(arg):
    rows, ok = [], True
    v = sys.version_info
    py_ok = v >= (3, 12)
    rows.append(("python", f"{v.major}.{v.minor}.{v.micro}" + ("" if py_ok else " — needs 3.12+: brew install python@3.12")))
    ok &= py_ok
    node = find_node()
    if node:
        r = subprocess.run([node, "--version"], capture_output=True, text=True)
        rows.append(("node", r.stdout.strip() or node))
    else:
        rows.append(("node", "not found — layout will run in the browser, slower"))
    p = config_path(arg)
    try:
        cfg = load(arg)
    except ConfigError as e:
        rows.append(("config", f"{p} — {e}"))
        cfg, ok = None, False
    else:
        rows.append(("config", "demo (fallback)" if cfg.fallback else f"{p} — found"))
    if cfg:
        exists = cfg.root.is_dir()
        rows.append(("root", f"{cfg.root_text} — {'exists' if exists else 'missing'}"))
        ok &= exists
        rows.append(("layers", f"{len(cfg.layer_names())} in the config" + (", entries per layer:" if exists else "")))
        if exists:
            per = Counter(layer for layer, *_ in cfg.iter_nodes())
            for name in cfg.layer_names():
                rows.append((f"  {name}", f"{per.get(name, 0)} entries"))
        rows.append(("port", str(cfg.port)))
    w = max(len(k) for k, _ in rows)
    print("\n".join(f"{k.ljust(w)}  {val}" for k, val in rows))
    return 0 if ok else 1


def plist_text(arg):
    cfg = load(arg)
    sub = {"{{REPO}}": str(REPO), "{{HOME}}": str(Path.home()), "{{PYTHON}}": sys.executable,
           "{{CONFIG}}": str(cfg.path), "{{INTERVAL}}": str(max(1, cfg.refresh_minutes) * 60)}
    text = TEMPLATE.read_text(encoding="utf-8")
    for k, v in sub.items():
        text = text.replace(k, v)
    return text


def dest():
    return Path.home() / "Library/LaunchAgents" / f"{LABEL}.plist"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--check", action="store_true", help="print python, node, config, root and layers (entries per layer)")
    g.add_argument("--launchd", action="store_true", help="install the launchd job")
    g.add_argument("--uninstall", action="store_true", help="remove the launchd job")
    ap.add_argument("--dry-run", action="store_true", help="print, change nothing")
    ap.add_argument("--config")
    a = ap.parse_args(argv)
    if a.check:
        return check(a.config)
    d = dest()
    if a.launchd:
        try:
            text = plist_text(a.config)
        except ConfigError as e:
            print(f"Second Brain OS: {e}", file=sys.stderr)
            return 2
        if a.dry_run:
            print(text, end="")
            print(f"(dry run: would write {d})")
            return 0
        d.parent.mkdir(parents=True, exist_ok=True)
        d.write_text(text, encoding="utf-8")
        print(f"plist written: {d}")
        print(f"load it: launchctl bootstrap gui/$(id -u) {d}")
        return 0
    print(f"unload it first: launchctl bootout gui/$(id -u) {d}")
    if a.dry_run:
        print(f"(dry run: would remove {d})")
    elif d.exists():
        d.unlink()
        print(f"plist removed: {d}")
    else:
        print(f"no plist at {d}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
