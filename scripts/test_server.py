"""server.py: a server in a thread on a free port over a temporary workspace and its map."""
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.parse import quote

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import config  # noqa: E402
import server  # noqa: E402
from testkit import w, workspace  # noqa: E402


def serve(cfg, data):
    srv = server.make_server(cfg, 0, data)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def stop(srv):
    srv.shutdown()
    srv.server_close()


def get(port, path, method="GET"):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    c.request(method, path)
    r = c.getresponse()
    body = r.read()
    c.close()
    return r.status, dict(r.getheaders()), body


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name).resolve()
        cls.cfg = config.load(workspace(base))
        r = cls.cfg.root
        w(r / "big.md", "x" * (200 * 1024 + 1))
        w(r / "doc.pdf", "%PDF")
        (r / "alias.md").symlink_to(r / "private" / "contracts" / "secret.md")
        w(base / "outside.md", "outside root")
        nodes = [
            {"id": "AGENTS.md", "layer": "core", "path": "AGENTS.md"},
            {"id": "notes/alpha.md", "layer": "notes", "path": "notes/alpha.md"},
            {"id": "big.md", "layer": "core", "path": "big.md"},
            {"id": "doc.pdf", "layer": "core", "path": "doc.pdf"},
            {"id": "alias.md", "layer": "core", "path": "alias.md"},          # a symlink into the private folder
            {"id": "escape.md", "layer": "core", "path": "../outside.md"},    # outside root
            {"id": "abs.md", "layer": "core", "path": str(base / "outside.md")},
            {"id": "nopath.md", "layer": "core"},
            {"id": "private/contracts/secret.md", "layer": "private", "path": "private/contracts/secret.md"},
            {"id": "sneaky.md", "layer": "core", "path": "private/contracts/secret.md"},  # wrong layer, private path
        ]
        cls.data = base / "data"
        w(cls.data / "brain.json", json.dumps({"nodes": nodes, "links": []}))
        cls.srv = serve(cls.cfg, cls.data)
        cls.port = cls.srv.server_address[1]

    @classmethod
    def tearDownClass(cls):
        stop(cls.srv)
        cls.tmp.cleanup()

    def req(self, path, method="GET"):
        return get(self.port, path, method)

    def test_index(self):
        code, h, body = self.req("/")
        self.assertEqual(code, 200)
        self.assertIn("charset=utf-8", h["Content-Type"])
        self.assertEqual(h["X-Content-Type-Options"], "nosniff")
        self.assertIn("default-src 'self'", h["Content-Security-Policy"])
        self.assertIn(b"<canvas", body)
        self.assertIn(b"<title>Second Brain OS</title>", body)

    def test_static(self):
        self.assertEqual(self.req("/web/gl.js")[0], 200)
        self.assertEqual(self.req("/web/vendor/d3.min.js")[0], 200)

    def test_traversal(self):
        for p in ("/web/../server.py", "/web/%2e%2e/server.py", "/web/", "/server.py", "/data/../server.py",
                  "/data/../brain.config.json"):
            self.assertEqual(self.req(p)[0], 404, p)

    def test_data(self):
        code, h, body = self.req("/data/brain.json")
        self.assertEqual(code, 200)
        self.assertEqual(h["Cache-Control"], "no-store")
        self.assertIn("nodes", json.loads(body))
        self.assertEqual(self.req("/data/panels.json")[0], 404)  # no such file
        self.assertEqual(self.req("/data/other.json")[0], 404)

    def test_file_ok(self):
        code, h, body = self.req("/api/file?id=notes/alpha.md")
        self.assertEqual(code, 200)
        self.assertEqual(h["Cache-Control"], "no-store")
        d = json.loads(body)
        self.assertEqual((d["id"], d["path"]), ("notes/alpha.md", "notes/alpha.md"))
        self.assertIn("Links [[notes/deep/beta]]", d["text"])

    def test_file_private_403(self):
        for nid in ("private/contracts/secret.md", "sneaky.md"):
            code, _, body = self.req("/api/file?id=" + quote(nid))
            self.assertEqual(code, 403, nid)
            self.assertNotIn(b"SECRET", body)

    def test_file_denied(self):
        for nid in ("missing.md", "../../etc/passwd", "alias.md", "escape.md", "abs.md", "big.md", "doc.pdf", "nopath.md"):
            code, _, body = self.req(f"/api/file?id={quote(nid)}")
            self.assertEqual((code, body), (404, b"not found"), nid)
        self.assertEqual(self.req("/api/file")[0], 404)
        self.assertEqual(self.req("/api/file?id=AGENTS.md&id=AGENTS.md")[0], 404)

    def test_methods(self):
        self.assertEqual(self.req("/", "POST")[0], 405)
        self.assertEqual(self.req("/api/file?id=AGENTS.md", "PUT")[0], 405)
        self.assertEqual(self.req("/", "FOO")[0], 405)
        code, _, body = self.req("/", "HEAD")
        self.assertEqual((code, body), (200, b""))

    def test_activity_route(self):
        self.srv.act_cache = None
        code, h, body = self.req("/api/activity")
        self.assertEqual(code, 200)
        self.assertEqual(h["Cache-Control"], "no-store")
        ids = [a["id"] for a in json.loads(body)["active"]]
        self.assertIn("notes/alpha.md", ids)  # just written
        for nid in ("private/contracts/secret.md", "sneaky.md", "alias.md", "escape.md", "abs.md", "nopath.md"):
            self.assertNotIn(nid, ids)
        self.assertEqual(self.req("/api/activity", "POST")[0], 405)

    def test_allowed_clients(self):
        for ip in ("127.0.0.1", "100.64.0.1", "100.101.102.103", "100.127.255.254"):
            self.assertTrue(server.allowed(ip), ip)
        for ip in ("192.168.1.45", "10.0.0.2", "100.128.0.1", "8.8.8.8", "::1", "junk"):
            self.assertFalse(server.allowed(ip), ip)

    def test_unknown_route(self):
        self.assertEqual(self.req("/api/other")[0], 404)

    def log_lines(self):
        p = self.data / server.PERF_LOG
        return p.read_text(encoding="utf-8").splitlines() if p.exists() else []

    def test_perf_log_ok(self):
        before = self.log_lines()
        rep = {"hub": "area:notes", "cases": [{"name": "base", "off": [], "frames": 240}]}
        code, _, body = self.req("/api/perf-log?d=" + quote(json.dumps(rep)))
        self.assertEqual((code, body), (204, b""))
        lines = self.log_lines()
        self.assertEqual(len(lines), len(before) + 1)
        row = json.loads(lines[-1])
        self.assertEqual((row["data"], row["ip"]), (rep, "127.0.0.1"))

    def test_perf_log_bad(self):
        before = self.log_lines()
        for q in ["", "?d=" + quote("{bad"), "?d=" + quote("[1]"), "?d=1&d=2", "?d=" + quote(json.dumps({"x": "a" * 20 * 1024}))]:
            self.assertEqual(self.req("/api/perf-log" + q)[0], 400, q[:40])
        self.assertEqual(self.log_lines(), before)

    def test_loopback_only(self):
        self.assertEqual(self.srv.server_address[0], "127.0.0.1")
        try:  # own LAN address: a UDP connect sends no packets
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as u:
                u.connect(("10.255.255.255", 1))
                ip = u.getsockname()[0]
        except OSError:
            ip = "127.0.0.1"
        if ip.startswith("127."):
            self.skipTest("no external address")
        with self.assertRaises(OSError):
            socket.create_connection((ip, self.port), timeout=1).close()


class ActivityTest(unittest.TestCase):
    """/api/activity: freshness window, order, limit 50, 3 s cache, built."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name).resolve()
        cls.cfg = config.load(workspace(base))
        now = time.time()
        nodes = []
        for i in range(55):  # fresh, i seconds ago — known order
            f = w(cls.cfg.root / "files" / f"f{i:02}.md")
            os.utime(f, (now - i, now - i))
            nodes.append({"id": f"f{i:02}.md", "layer": "core", "path": f"files/f{i:02}.md"})
        old = w(cls.cfg.root / "files" / "old.md")
        os.utime(old, (now - server.ACTIVE_WINDOW_S - 60,) * 2)
        nodes += [{"id": "old.md", "layer": "core", "path": "files/old.md"}, {"id": "gone.md", "layer": "core", "path": "files/gone.md"}]
        cls.files = cls.cfg.root / "files"
        cls.bp = w(base / "data" / "brain.json", json.dumps({"nodes": nodes, "links": []}))
        cls.srv = serve(cls.cfg, base / "data")
        cls.port = cls.srv.server_address[1]

    @classmethod
    def tearDownClass(cls):
        stop(cls.srv)
        cls.tmp.cleanup()

    def act(self):
        return json.loads(get(self.port, "/api/activity")[2])

    def test_window_order_limit(self):
        self.srv.act_cache = None
        ids = [a["id"] for a in self.act()["active"]]
        self.assertEqual(len(ids), server.ACTIVE_MAX)
        self.assertEqual(ids[:3], ["f00.md", "f01.md", "f02.md"])  # newest first
        self.assertNotIn("old.md", ids)
        self.assertNotIn("gone.md", ids)

    def test_built(self):
        self.srv.act_cache = None
        self.assertEqual(self.act()["built"], int(self.bp.stat().st_mtime))
        moved = self.bp.with_name("brain.json.off")
        self.bp.rename(moved)
        try:
            self.srv.act_cache = None
            d = self.act()
            self.assertEqual((d["built"], d["active"]), (0, []))
        finally:
            moved.rename(self.bp)
            self.srv.act_cache = None

    def test_cache(self):
        self.srv.act_cache = None
        first = self.act()
        f = self.files / "f00.md"
        st = f.stat().st_mtime
        os.utime(f, (st - server.ACTIVE_WINDOW_S - 60,) * 2)  # out of the window, but the cache is still alive
        try:
            self.assertEqual(self.act(), first)
            mono, body = self.srv.act_cache
            self.srv.act_cache = (mono - server.ACTIVE_CACHE_S - 1, body)  # the cache is stale
            self.assertNotIn("f00.md", [a["id"] for a in self.act()["active"]])
        finally:
            os.utime(f, (st, st))
            self.srv.act_cache = None


if __name__ == "__main__":
    unittest.main()
