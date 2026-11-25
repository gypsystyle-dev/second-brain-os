"""scripts/build_panels.py on a temporary workspace with fixed mtimes and --now."""
import contextlib
import datetime as dt
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_panels  # noqa: E402
import config  # noqa: E402
from testkit import workspace  # noqa: E402

NOW = dt.datetime(2026, 11, 3, 18, 0)


def at(path, when):
    t = when.timestamp()
    os.utime(path, (t, t))


class PanelsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name).resolve()
        cls.cfg = config.load(workspace(base))
        old = NOW - dt.timedelta(days=30)
        for layer, kind, rel, _ in cls.cfg.iter_nodes():
            at(cls.cfg.root / rel, old)
        r = cls.cfg.root
        at(r / "notes/alpha.md", NOW.replace(hour=9))
        at(r / "README.md", NOW.replace(hour=11))
        at(r / "specs/001-start.md", NOW - dt.timedelta(days=2))
        at(r / "apps/one/plan.md", NOW - dt.timedelta(days=13))
        at(r / "apps/one/README.md", NOW - dt.timedelta(days=14))  # outside the 14-day window
        at(r / "private/id.pdf", NOW.replace(hour=10))  # private files never show up
        at(r / "skills/brief/SKILL.md", NOW + dt.timedelta(hours=1))  # "later today" than --now is not today yet
        cls.p = build_panels.build(cls.cfg, NOW)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_keys(self):
        self.assertEqual(set(self.p), {"built", "name", "today", "recent", "tasks", "skills"})

    def test_today(self):
        self.assertEqual([(x["id"], x["time"]) for x in self.p["today"]], [("README.md", "11:00"), ("notes/alpha.md", "09:00")])

    def test_recent(self):
        days = {d["date"]: d for d in self.p["recent"]}
        self.assertEqual(sorted(days), ["2026-10-21", "2026-11-01", "2026-11-03"])
        self.assertEqual(days["2026-11-01"]["files"], [{"id": "specs/001-start.md", "label": "001-start.md"}])
        self.assertEqual(self.p["recent"][0]["date"], "2026-11-03")  # newest day first
        self.assertNotIn("private/id.pdf", json.dumps(self.p))

    def test_tasks_open_only(self):
        self.assertEqual(self.p["tasks"], [{"id": "tasks#first", "anchor": "first", "title": "First task",
                                            "text": "do it, see [[notes/alpha]]"}])

    def test_skills(self):
        self.assertEqual(self.p["skills"], [{"id": "skills/brief/SKILL.md", "name": "brief"}])

    def test_cli(self):
        out = Path(self.tmp.name) / "out" / "panels.json"
        with contextlib.redirect_stdout(io.StringIO()) as said:
            code = build_panels.main(["--config", str(self.cfg.path), "--out", str(out), "--now", "2026-11-03T18:00"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.read_text())["built"], "2026-11-03T18:00:00")
        self.assertIn("open tasks 1", said.getvalue())


if __name__ == "__main__":
    unittest.main()
