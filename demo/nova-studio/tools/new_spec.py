#!/usr/bin/env python3
"""Create specs/NNN-<name>.md with the next free number: new_spec.py short-name"""
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
name = sys.argv[1] if len(sys.argv) > 1 else "untitled"
nums = [int(p.name[:3]) for p in (root / "specs").glob("[0-9][0-9][0-9]-*.md")]
path = root / "specs" / f"{max(nums, default=0) + 1:03d}-{name}.md"
path.write_text(f"---\nstatus: queued\n---\n\n# {name}\n")
print(path.relative_to(root))
