"""scripts/build_brain.py: a temporary workspace (links, tasks, private tree) and the demo workspace (the shape of brain.json)."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_brain  # noqa: E402
import config  # noqa: E402
from testkit import DEMO_CONFIG, workspace  # noqa: E402


def visible_links(data):
    """Links left on the graph when leaves are hidden (as web/gl.js load: a leaf has one link or none, area and root never)."""
    deg = Counter()
    for l in data["links"]:
        deg[l["s"]] += 1
        deg[l["t"]] += 1
    kind = {n["id"]: n["kind"] for n in data["nodes"]}
    shown = lambda i: kind[i] in ("area", "root") or deg[i] > 1  # noqa: E731
    return [l for l in data["links"] if shown(l["s"]) and shown(l["t"])]


class BuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name).resolve()
        cls.b, cls.data = build_brain.build(config.load(workspace(base)))
        cls.nodes = {n["id"]: n for n in cls.data["nodes"]}
        cls.links = {(l["s"], l["t"], l["type"]) for l in cls.data["links"]}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_header(self):
        self.assertEqual(self.data["root"], "./ws")
        self.assertEqual(self.data["layers"], ["core", "skills", "notes", "apps", "work", "private"])
        self.assertEqual(self.data["private"], ["private"])

    def test_root_node(self):
        self.assertEqual(self.nodes["AGENTS.md"]["kind"], "root")
        self.assertEqual([n["id"] for n in self.data["nodes"] if n["kind"] == "root"], ["AGENTS.md"])

    def test_relative_paths(self):
        for n in self.data["nodes"]:
            self.assertFalse(n["path"].startswith("/"), n)
        self.assertEqual(self.nodes["notes/alpha.md"]["path"], "notes/alpha.md")

    def test_note_alias(self):
        self.assertEqual(self.nodes["notes/alpha.md"]["note"], "First note")
        self.assertEqual(self.nodes["notes/alpha.md"]["alias"], "Alpha Note")
        self.assertEqual(self.nodes["specs/001-start.md"]["note"], "queued · Start")

    def test_links(self):
        self.assertIn(("AGENTS.md", "notes/alpha.md", "wikilink"), self.links)
        self.assertIn(("AGENTS.md", "README.md", "mdlink"), self.links)
        self.assertIn(("notes/alpha.md", "notes/deep/beta.md", "wikilink"), self.links)
        self.assertIn(("skills/brief/SKILL.md", "notes/deep/beta.md", "wikilink"), self.links)  # a unique bare name
        self.assertIn(("apps/one/README.md", "apps/one/plan.md", "wikilink"), self.links)
        self.assertIn(("notes/alpha.md", "area:notes", "parent"), self.links)

    def test_tasks(self):
        t = self.nodes["tasks#first"]
        self.assertEqual((t["kind"], t["layer"], t["label"], t["path"]), ("task", "work", "First task", "TASKS.md"))
        self.assertIn(("tasks#first", "TASKS.md", "anchor"), self.links)
        self.assertIn(("tasks#first", "notes/alpha.md", "wikilink"), self.links)
        self.assertTrue(self.nodes["tasks#old"]["note"].startswith("done"))
        self.assertEqual(len([i for i in self.nodes if i.startswith("tasks#")]), 2)  # a line without ^anchor is no card

    def test_areas(self):
        areas = {n["area"] for n in self.data["nodes"]}
        self.assertEqual(areas, {"core", "skills", "notes", "one", "two", "work", "private"})
        self.assertEqual(self.nodes["area:one"]["kind"], "area")

    def test_private_tree(self):
        priv = {i: n for i, n in self.nodes.items() if n["layer"] == "private"}
        self.assertEqual(set(priv), {"private/contracts", "private/contracts/secret.md", "private/id.pdf"})
        self.assertTrue(all(n["note"] == "" and n["alias"] is None for n in priv.values()))
        self.assertIn(("private/contracts", "private/contracts/secret.md", "parent"), self.links)
        self.assertIn(("private/id.pdf", "area:private", "parent"), self.links)
        self.assertNotIn("TOP SECRET", json.dumps(self.data))

    def test_no_wikilink_into_private(self):
        self.assertIsNone(self.b.wiki("private/contracts/secret"))


class DemoTest(unittest.TestCase):
    """DoD of spec 292 on demo/nova-studio: relative root, seven layers in config order, >= 8 nodes per layer, no "other"."""

    @classmethod
    def setUpClass(cls):
        cls.cfg = config.load(DEMO_CONFIG)
        cls.b, cls.data = build_brain.build(cls.cfg)

    def test_shape(self):
        d = self.data
        self.assertEqual(d["root"], "./nova-studio")
        self.assertEqual(d["layers"], ["core", "skills", "tools", "memory", "apps", "work", "private"])
        per = Counter(n["layer"] for n in d["nodes"] if n["kind"] != "area")
        for layer in d["layers"]:
            self.assertGreaterEqual(per[layer], 8, layer)
        self.assertFalse([n for n in d["nodes"] if "/" + "Users/" in n["path"] or n["path"].startswith("/")])
        self.assertNotIn("other", {n["area"] for n in d["nodes"]})
        self.assertEqual({n["note"] for n in d["nodes"] if n["layer"] == "private"}, {""})
        self.assertEqual({n["area"] for n in d["nodes"] if n["layer"] == "apps"}, {"atlas-landing", "pulse-app", "orbit-kit"})

    def test_connected(self):
        shown = visible_links(self.data)
        self.assertGreaterEqual(len([l for l in shown if l["type"] != "parent"]), 60)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as t:
            out = Path(t) / "brain.json"
            with contextlib.redirect_stdout(io.StringIO()) as said:
                self.assertEqual(build_brain.main(["--config", str(DEMO_CONFIG), "--out", str(out), "--no-layout"]), 0)
            self.assertTrue(said.getvalue().startswith("nodes "))
            self.assertEqual(json.loads(out.read_text())["name"], "nova-studio")


if __name__ == "__main__":
    unittest.main()
