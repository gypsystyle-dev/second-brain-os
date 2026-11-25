"""The private layer of the demo is structure only: brain.json carries names, never content; the server refuses its files."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import build_brain  # noqa: E402
import config  # noqa: E402
from test_server import get, serve, stop  # noqa: E402
from testkit import DEMO_CONFIG, w, workspace  # noqa: E402


class NoPrivateContentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name).resolve()
        cls.cfg = config.load(DEMO_CONFIG)
        _, cls.data = build_brain.build(cls.cfg)
        w(base / "data" / "brain.json", json.dumps(cls.data))
        cls.srv = serve(cls.cfg, base / "data")
        cls.port = cls.srv.server_address[1]
        cls.priv = [n for n in cls.data["nodes"] if n["layer"] == "private"]

    @classmethod
    def tearDownClass(cls):
        stop(cls.srv)
        cls.tmp.cleanup()

    def test_private_nodes_have_no_note(self):
        self.assertGreaterEqual(len(self.priv), 10)
        for n in self.priv:
            self.assertEqual((n["note"], n["alias"]), ("", None), n["id"])
            self.assertEqual(n["label"], Path(n["id"]).name)

    def test_demo_private_files_are_empty(self):
        files = [p for p in (self.cfg.root / "private").rglob("*") if p.is_file()]
        self.assertEqual(len(files), 10)
        self.assertEqual({p.stat().st_size for p in files}, {0})

    def test_server_403(self):
        for n in self.priv:
            self.assertEqual(get(self.port, "/api/file?id=" + n["id"])[0], 403, n["id"])

    def test_server_wiki_200(self):
        code, _, body = get(self.port, "/api/file?id=wiki/index.md")
        self.assertEqual(code, 200)
        self.assertIn("# Index", json.loads(body)["text"])

    def test_content_never_read(self):
        # a private file with content: neither the map nor the server may carry it
        with tempfile.TemporaryDirectory() as t:
            cfg = config.load(workspace(Path(t)))
            _, data = build_brain.build(cfg)
            self.assertNotIn("TOP SECRET", json.dumps(data))


if __name__ == "__main__":
    unittest.main()
