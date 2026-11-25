"""The four public documents (spec 293): LICENSE, AGENTS.md (Origin), INSTALL.md (the guide for the owner's agent), README.md."""
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from test_stoplist import ALLOWED, CYR, FOLDER, TERMS  # noqa: E402

# built from parts so that this file does not match the stop-list itself
ATTRIBUTION = "Second Brain OS by " + "Gyp" + "sy Style · https://" + "gyp" + "systyle.art"
DOCS = ("LICENSE", "AGENTS.md", "INSTALL.md", "README.md")


def text(name):
    return (ROOT / name).read_text(encoding="utf-8")


class DocsTest(unittest.TestCase):
    def test_license_is_mit(self):
        t = text("LICENSE")
        self.assertTrue(t.startswith("MIT License\n"))
        self.assertIn("Copyright (c) 2026 " + "Gyp" + "sy Style", t)

    def test_readme_attribution_request(self):
        self.assertIn(ATTRIBUTION, text("README.md"))

    def test_agents_origin(self):
        t = text("AGENTS.md")
        self.assertIn("\n## Origin\n", t)
        origin = t.split("\n## Origin\n", 1)[1]
        self.assertIn(ATTRIBUTION, origin)

    def test_claude_md_is_a_link(self):
        p = ROOT / "CLAUDE.md"
        self.assertTrue(p.is_symlink())
        self.assertEqual(p.readlink().as_posix(), "AGENTS.md")

    def test_install_steps(self):
        t = text("INSTALL.md")
        for k in range(1, 6):
            self.assertRegex(t, rf"(?m)^## {k}\. ")

    def test_readme_links(self):
        t = text("README.md")
        self.assertIn("INSTALL.md", t)
        self.assertIn("docs/config.md", t)
        self.assertTrue((ROOT / "docs/screenshot-links.png").is_file())

    def test_no_cyrillic_no_stoplist(self):
        hits = []
        for name in DOCS:
            for k, line in enumerate(text(name).splitlines(), 1):
                low = line.lower()
                if CYR.search(line):
                    hits.append(f"{name}:{k}: cyrillic")
                if FOLDER.search(line):
                    hits.append(f"{name}:{k}: folder")
                hits += [f"{name}:{k}: {t}" for t in TERMS if t.lower() in low and (t == "/" + "Users/" or name not in ALLOWED)]
        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
