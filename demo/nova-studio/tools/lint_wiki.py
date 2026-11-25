#!/usr/bin/env python3
"""Notes in wiki/ without a title line or without a single link."""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
for p in sorted((root / "wiki").glob("*.md")):
    text = p.read_text()
    if not text.startswith("# "):
        print(f"{p.name}: no title")
    if "[[" not in text:
        print(f"{p.name}: no links")
