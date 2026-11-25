#!/usr/bin/env python3
"""Build wiki/index.md lines from the note titles in wiki/."""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
for p in sorted((root / "wiki").glob("*.md")):
    title = next((l[2:] for l in p.read_text().splitlines() if l.startswith("# ")), p.stem)
    print(f"- [[wiki/{p.stem}]] — {title}")
