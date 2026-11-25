"""Shared by the builders and the server: file mtime, atomic JSON write, markdown frontmatter, task cards.
Imported via sys.path (the scripts/ folder), not as a package: the builders run as plain scripts."""
import json
import os
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # never leave __pycache__ next to the scripts
HERE = Path(__file__).resolve().parent  # scripts/
MAX_FILE = 200 * 1024  # the server does not send file text larger than this
# a task card: "- [ ] **Title** — text … ^anchor" (or "- [x] …" when done)
CARD = re.compile(r"^\s*[-*] \[( |x|X)\] (.*?)\s+\^([A-Za-z0-9_-]+)\s*$")
TITLE = re.compile(r"\*\*(.+?)\*\*")


def mtime(path):
    """File modification time in seconds (float); None if there is no such file or path is not a path."""
    try:
        return Path(path).stat().st_mtime
    except (OSError, TypeError):
        return None


def dump_json(path, obj):
    """obj -> path: JSON with indent=1, no \\u escapes, trailing newline; written to path.tmp and os.replace'd."""
    text = json.dumps(obj, ensure_ascii=False, indent=1)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text + "\n", encoding="utf-8")
    os.replace(tmp, path)
    return text


def frontmatter(text):
    """({key: value}, body) of a markdown file with a leading "---" block; indented or "- " lines join the previous value."""
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---", 4)
    if end < 0:
        return {}, text
    fm, key = {}, None
    for line in text[4:end].splitlines():
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if m:
            key = m.group(1)
            fm[key] = m.group(2).strip()
        elif key and line.strip():
            fm[key] = (fm[key] + " " + line.strip()).strip()
    body = text[end + 4:]
    return fm, body[1:] if body.startswith("\n") else body


class Card:
    __slots__ = ("anchor", "title", "text", "done", "line")

    def __init__(self, anchor, title, text, done, line):
        self.anchor, self.title, self.text, self.done, self.line = anchor, title, text, done, line


def cards(text):
    """Task cards of a markdown file, in file order; a repeated anchor keeps the first card."""
    out, seen = [], set()
    for k, line in enumerate(text.splitlines(), 1):
        m = CARD.match(line)
        if not m or m.group(3) in seen:
            continue
        seen.add(m.group(3))
        body = m.group(2).strip()
        t = TITLE.search(body)
        title = t.group(1).strip() if t else body
        rest = (body[t.end():] if t else "").strip().lstrip("—–-:").strip()
        out.append(Card(m.group(3), title, rest, m.group(1) != " ", k))
    return out
