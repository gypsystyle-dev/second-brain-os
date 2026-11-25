#!/usr/bin/env python3
"""Count open and done task cards in TASKS.md."""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
lines = (root / "TASKS.md").read_text().splitlines()
open_n = sum(l.startswith("- [ ]") for l in lines)
done_n = sum(l.startswith("- [x]") for l in lines)
print(f"open {open_n} · done {done_n}")
