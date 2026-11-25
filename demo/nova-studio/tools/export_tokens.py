#!/usr/bin/env python3
"""Print the tokens of apps/atlas-landing/tokens.json as CSS variables."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
tokens = json.loads((root / "apps/atlas-landing/tokens.json").read_text())
print(":root {")
for k, v in tokens.items():
    print(f"  --{k.replace('.', '-')}: {v};")
print("}")
