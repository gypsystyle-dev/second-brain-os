"""scripts/config.py on a temporary workspace: order of layers, globs, areas, skip, the structure-only private layer."""
import contextlib
import datetime
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_brain  # noqa: E402
import build_panels  # noqa: E402
import config  # noqa: E402
from testkit import LAYERS, w, workspace  # noqa: E402


class ConfigTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name).resolve()
        self.path = workspace(self.base)
        self.cfg = config.load(self.path)
        self.rows = list(self.cfg.iter_nodes())
        self.by = {rel: (layer, kind, area) for layer, kind, rel, area in self.rows}

    def tearDown(self):
        self.tmp.cleanup()

    def test_root_and_fields(self):
        self.assertEqual(self.cfg.root, self.base / "ws")
        self.assertEqual(self.cfg.root_text, "./ws")
        self.assertEqual(self.cfg.port, 8899)
        self.assertEqual(self.cfg.layer_names(), list(LAYERS))
        self.assertEqual(self.cfg.private_layers(), ["private"])

    def test_layer_order_first_wins(self):
        layers = [layer for layer, *_ in self.rows]
        self.assertEqual(sorted(set(layers), key=layers.index), list(LAYERS))  # yielded in config order
        self.assertEqual(self.rows[0][2], "AGENTS.md")
        self.assertEqual(len(self.rows), len(self.by))  # no file twice

    def test_globs_and_kinds(self):
        self.assertEqual(self.by["skills/brief/SKILL.md"], ("skills", "skill", "skills"))
        self.assertEqual(self.by["notes/deep/beta.md"], ("notes", "memory", "notes"))  # ** reaches nested folders
        self.assertEqual(self.by["specs/001-start.md"], ("work", "run", "work"))

    def test_tasks_file_belongs_to_its_layer(self):
        # "*.md" of core would match TASKS.md first; the tasks file is reserved for the layer that names it
        self.assertEqual(self.by["TASKS.md"], ("work", "file", "work"))

    def test_area_folder(self):
        self.assertEqual(self.by["apps/one/README.md"][2], "one")
        self.assertEqual(self.by["apps/two/src/main.py"], ("apps", "file", "two"))  # "apps/*/**" -> files, not folders

    def test_skip(self):
        self.assertFalse(any("node_modules" in rel for rel in self.by))

    def test_private_structure_only(self):
        priv = {rel: kind for layer, kind, rel, _ in self.rows if layer == "private"}
        self.assertEqual(priv, {"private/contracts": "dir", "private/contracts/secret.md": "file", "private/id.pdf": "file"})
        self.assertTrue(self.cfg.is_private("private/contracts/secret.md"))
        self.assertFalse(self.cfg.is_private("privateer.md"))
        # names only: an unreadable file is still listed, its content is never opened
        f = self.cfg.root / "private" / "contracts" / "secret.md"
        os.chmod(f, 0)
        try:
            self.assertIn("private/contracts/secret.md", [r for _, _, r, _ in config.load(self.path).iter_nodes()])
        finally:
            os.chmod(f, 0o644)

    def test_private_not_reached_by_other_globs(self):
        layers = dict(LAYERS, notes={"glob": ["**/*.md"], "kind": "memory"})
        p = workspace(self.base / "b", layers=layers)
        rows = list(config.load(p).iter_nodes())
        self.assertEqual({l for l, _, r, _ in rows if r.startswith("private/")}, {"private"})

    def test_unknown_keys_warn(self):
        p = workspace(self.base / "c", layers=dict(LAYERS, extra={"glob": ["*.md"], "colour": "red"}), wat=1)
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            config.load(p)
        self.assertIn("unknown key 'wat'", err.getvalue())
        self.assertIn("layer 'extra': unknown key 'colour'", err.getvalue())

    def test_bad_kind(self):
        p = workspace(self.base / "d", layers={"core": {"glob": ["*.md"], "kind": "banana"}})
        with self.assertRaises(config.ConfigError):
            config.load(p)

    def test_missing_config(self):
        with self.assertRaises(config.MissingConfig):
            config.load(self.base / "nope.json")
        r = subprocess.run([sys.executable, str(HERE / "build_brain.py"), "--no-layout", "--config", str(self.base / "nope.json")],
                           cwd=self.base / "ws", capture_output=True, text=True)
        self.assertEqual(r.returncode, 2)
        self.assertIn("Second Brain OS: no brain.config.json — run the install guide (INSTALL.md)", r.stderr)

    def test_no_root_config_falls_back_to_demo(self):
        out = self.base / "out" / "brain.json"
        r = subprocess.run([sys.executable, str(HERE / "build_brain.py"), "--no-layout", "--out", str(out)], cwd=self.base / "ws",
                           capture_output=True, text=True, env={**os.environ, "SBOS_CONFIG": ""})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(config.FALLBACK, r.stderr)
        self.assertEqual(r.stderr.count("\n"), 1)  # one line
        self.assertEqual(json.loads(out.read_text())["name"], "nova-studio")

    def test_home_glob(self):
        home = self.base / "home"
        w(home / ".claude" / "skills" / "far" / "SKILL.md", "---\nname: far\n---\n")
        layers = dict(LAYERS, skills={"glob": ["skills/*/SKILL.md", "~/.claude/skills/*/SKILL.md"], "kind": "skill", "area": "folder"})
        p = workspace(self.base / "e", layers=layers)
        with mock.patch.dict(os.environ, {"HOME": str(home)}):
            cfg = config.load(p)
            rows = {rel: (layer, area) for layer, _, rel, area in cfg.iter_nodes()}
            self.assertEqual(rows["~/.claude/skills/far/SKILL.md"], ("skills", "far"))
            b, data = build_brain.build(cfg)
            panels = build_panels.build(cfg, datetime.datetime.now())
        paths = [n["path"] for n in data["nodes"]]
        self.assertIn("~/.claude/skills/far/SKILL.md", paths)
        self.assertFalse([x for x in paths if x.startswith("/") or str(home) in x])
        self.assertIn("far", [s["name"] for s in panels["skills"]])

    def test_absolute_root_under_home(self):
        home = self.base
        p = workspace(self.base / "f")
        data = json.loads(p.read_text())
        p.write_text(json.dumps(dict(data, root=str(p.parent / "ws"))))
        with mock.patch.dict(os.environ, {"HOME": str(home)}):
            cfg = config.load(p)
            self.assertEqual(build_brain.build(cfg)[1]["root"], "~/f/ws")
        self.assertEqual(config.load(self.path).root_shown, "./ws")  # a relative root stays as written

    def test_env_var(self):
        r = subprocess.run([sys.executable, str(HERE / "config.py")], cwd=self.base / "ws",
                           capture_output=True, text=True, env={**os.environ, "SBOS_CONFIG": str(self.path)})
        self.assertEqual((r.returncode, r.stdout.strip()), (0, str(self.base / "ws")))


if __name__ == "__main__":
    unittest.main()
