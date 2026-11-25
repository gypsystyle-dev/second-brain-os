"""scripts/common.py: mtime, atomic JSON write, frontmatter, task cards."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402


class CommonTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_mtime(self):
        p = self.base / "f.txt"
        p.write_text("x")
        self.assertIsInstance(common.mtime(p), float)
        self.assertIsNone(common.mtime(self.base / "missing"))
        self.assertIsNone(common.mtime(None))

    def test_dump_json(self):
        p = self.base / "out/data.json"
        text = common.dump_json(p, {"name": ["é", 2]})
        self.assertEqual(p.read_text(encoding="utf-8"), text + "\n")
        self.assertEqual(json.loads(text), {"name": ["é", 2]})
        self.assertIn("é", text)  # no \u escapes
        self.assertEqual(sorted(x.name for x in p.parent.iterdir()), ["data.json"])  # no .tmp left

    def test_frontmatter(self):
        fm, body = common.frontmatter("---\nname: a\ndescription: one\n  two\naliases:\n  - X\n---\n\n# Body\n")
        self.assertEqual(fm, {"name": "a", "description": "one two", "aliases": "- X"})
        self.assertEqual(body, "\n# Body\n")
        self.assertEqual(common.frontmatter("# no header\n"), ({}, "# no header\n"))

    def test_cards(self):
        cs = common.cards("# T\n- [ ] **One** — first thing ^a1\n- [x] **Two**: done ^b-2\n- [ ] plain card ^c\n"
                          "- [ ] **Dup** ^a1\n- [ ] no anchor\n")
        self.assertEqual([(c.anchor, c.title, c.text, c.done) for c in cs],
                         [("a1", "One", "first thing", False), ("b-2", "Two", "done", True), ("c", "plain card", "", False)])
        self.assertEqual(cs[0].line, 2)


if __name__ == "__main__":
    unittest.main()
