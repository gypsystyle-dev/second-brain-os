"""Stop-list over the whole repository (everything but .git): no author identity, no names of the author's folders or
products, no absolute home paths, no Cyrillic. The author's name and site are allowed only in the UI credit line,
README, LICENSE and AGENTS.md (its Origin section)."""
import re
import subprocess
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
# built from parts so that this file does not match itself
TERMS = [
    "vse" + "volod", "beli" + "kov", "gyp" + "gystyle", "gyp" + "sy",  # the last one also covers the old product name
    "bel" + "grade", "keep" + "ers", "photo" + "book", "limas" + "sol", "/" + "Users/",
]
CREDIT = "Second Brain OS · by " + "Gyp" + "sy Style · " + "gyp" + "systyle.art"
ALLOWED = {"README.md", "LICENSE", "AGENTS.md"}  # may name the author (spec 293); still no Cyrillic, no paths
FOLDER = re.compile(r"(?<![\w-])\d\d-[A-Z][A-Z0-9_-]+")  # NN-NAME project folders
CYR = re.compile("[\u0400-\u04ff]")


def files():
    """Every file of the working tree but .git and caches: tracked and untracked."""
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True)
    names = out.stdout.splitlines() if out.returncode == 0 else [str(p.relative_to(ROOT)) for p in ROOT.rglob("*") if p.is_file()]
    return [ROOT / n for n in names if ".git/" not in n and (ROOT / n).is_file() and not (ROOT / n).is_symlink()]


class StoplistTest(unittest.TestCase):
    def test_stoplist(self):
        hits = []
        for f in files():
            rel = f.relative_to(ROOT).as_posix()
            data = f.read_bytes()
            try:
                text = data.decode("utf-8")
            except UnicodeDecodeError:  # binary (png): byte search for the terms
                low = data.lower()
                hits += [f"{rel}: {t}" for t in TERMS if t.lower().encode() in low]
                continue
            for k, line in enumerate(text.splitlines(), 1):
                low = line.lower()
                if CYR.search(line):
                    hits.append(f"{rel}:{k}: cyrillic")
                if FOLDER.search(line):
                    hits.append(f"{rel}:{k}: folder {FOLDER.search(line).group(0)}")
                for t in TERMS:
                    if t.lower() not in low:
                        continue
                    credit = rel == "web/index.html" and CREDIT in line
                    if t == "/" + "Users/" or not (rel in ALLOWED or credit):
                        hits.append(f"{rel}:{k}: {t}")
        self.assertEqual(hits, [])

    def test_credit_line(self):
        html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        self.assertIn(f'href="https://{"gyp" + "systyle"}.art"', html)
        self.assertIn(CREDIT, html)


if __name__ == "__main__":
    unittest.main()
