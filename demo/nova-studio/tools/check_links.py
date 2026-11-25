#!/usr/bin/env python3
"""Print wikilinks that point to no file."""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
for p in root.rglob("*.md"):
    if "private" in p.relative_to(root).parts:
        continue
    for t in re.findall(r"\[\[([^\]|#]+)", p.read_text()):
        if not ((root / t).exists() or (root / f"{t}.md").exists()):
            print(f"{p.relative_to(root)}: {t}")
