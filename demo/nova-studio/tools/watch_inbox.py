#!/usr/bin/env python3
"""Print files in ./inbox that are newer than the last ingest (inbox/.last)."""
from pathlib import Path

inbox = Path(__file__).resolve().parent.parent / "inbox"
if not inbox.is_dir():
    print("no inbox folder")
    raise SystemExit(0)
last = (inbox / ".last").stat().st_mtime if (inbox / ".last").exists() else 0
for p in sorted(inbox.iterdir()):
    if p.name != ".last" and p.stat().st_mtime > last:
        print(f"new: {p.name} — run the ingest skill")
