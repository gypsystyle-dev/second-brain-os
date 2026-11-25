#!/usr/bin/env python3
"""Second Brain OS server: the page in web/, data/ and the text of a file from the map — 127.0.0.1 (and the Tailscale address
with --tailscale), read-only (the only write is the /api/perf-log diagnostics log).

  python3 server.py [--config brain.config.json] [--port N] [--tailscale]

The port comes from the config (default 8800), --port overrides it. Routes and rules — docs/architecture.md ("Server").
"""
import argparse
import ipaddress
import subprocess
import threading
import json
import sys
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

sys.dont_write_bytecode = True  # never leave __pycache__ next to the code
sys.path.insert(0, str(Path(__file__).resolve().parent / "scripts"))  # common.py, config.py
from common import MAX_FILE  # noqa: E402
from config import load_or_exit  # noqa: E402

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
DATA = HERE / "data"
HOST = "127.0.0.1"
PORT = 8800
DATA_FILES = {"brain.json", "panels.json"}
TEXT_EXT = {".md", ".py", ".sh", ".mjs", ".js", ".json", ".txt", ".yaml", ".yml", ".toml", ".css", ".html"}
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
         ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"}
CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'"
ACTIVE_WINDOW_S = 900  # /api/activity: a map file changed no more than N seconds ago means "work in progress"
ACTIVE_MAX = 50
ACTIVE_CACHE_S = 3     # do not stat every file on every poll of the page
PERF_LOG = "perf-device.jsonl"  # /api/perf-log: bisect reports from a phone, one line per report
PERF_MAX = 16 * 1024            # report body after decoding, bytes
# Who may ask: this Mac itself and devices of your own Tailscale network (100.64.0.0/10); the local Wi-Fi may not.
ALLOWED_NETS = (ipaddress.ip_network("127.0.0.0/8"), ipaddress.ip_network("100.64.0.0/10"))
TAILSCALE_CLI = ("/Applications/Tailscale.app/Contents/MacOS/Tailscale", "tailscale")


def allowed(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(a in n for n in ALLOWED_NETS)


def tailscale_ip():
    """IPv4 of this Mac in the Tailscale network, or None (Tailscale is not installed or not connected)."""
    for cli in TAILSCALE_CLI:
        try:
            out = subprocess.run([cli, "ip", "-4"], capture_output=True, text=True, timeout=5).stdout.split()
        except (OSError, subprocess.TimeoutExpired):
            continue
        if out and allowed(out[0]) and not out[0].startswith("127."):
            return out[0]
    return None


class Server(ThreadingHTTPServer):
    # The page loads ~20 modules at once; the default queue (5) dropped connections — an empty graph until reload.
    request_queue_size = 64
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    server_version = "second-brain-os"
    sys_version = ""
    data_dir = DATA
    cfg = None  # Config: root, private folders (make_server binds it)

    # ---------- routes ----------

    def do_GET(self):
        self.route(head=False)

    def do_HEAD(self):
        self.route(head=True)

    def route(self, head):
        if not allowed(self.client_address[0]):
            return self.send(403, b"forbidden", ".txt", head, True)
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path == "/":
            return self.send_file(WEB / "index.html", head)
        if path.startswith("/web/"):
            target = (WEB / path[len("/web/"):]).resolve()
            if not target.is_relative_to(WEB.resolve()):
                return self.not_found(head)
            return self.send_file(target, head)
        if path.startswith("/data/") and path[len("/data/"):] in DATA_FILES:
            return self.send_file(self.data_dir / path[len("/data/"):], head, no_store=True)
        if path == "/api/file":
            ids = parse_qs(url.query).get("id", [])
            body = self.file_text(ids[0]) if len(ids) == 1 else None
            if body == 403:
                return self.send(403, b"forbidden: structure-only layer", ".txt", head, True)
            if body is None:
                return self.not_found(head, no_store=True)
            return self.send(200, json.dumps(body, ensure_ascii=False).encode(), ".json", head, no_store=True)
        if path == "/api/activity":
            return self.send(200, self.activity(), ".json", head, no_store=True)
        if path == "/api/perf-log":
            return self.perf_log(url.query, head)
        return self.not_found(head)

    def perf_log(self, query, head):
        """Bisect report: ?d=<JSON object> up to PERF_MAX bytes -> line {"ts","ip","data"} in data/perf-device.jsonl, 204;
        else 400. The server stays GET-only: the report is in the query (diagnostics over Tailscale); HEAD checks but does not write."""
        ds = parse_qs(query).get("d", [])
        try:
            data = json.loads(ds[0]) if len(ds) == 1 and len(ds[0].encode()) <= PERF_MAX else None
        except ValueError:
            data = None
        if not isinstance(data, dict):
            return self.send(400, b"bad request", ".txt", head, no_store=True)
        if not head:
            ts = datetime.now().astimezone().isoformat(timespec="seconds")
            line = json.dumps({"ts": ts, "ip": self.client_address[0], "data": data}, ensure_ascii=False)
            try:
                with open(self.data_dir / PERF_LOG, "a", encoding="utf-8") as f:
                    f.write(line + "\n")
            except OSError:
                return self.send(500, b"log not written", ".txt", head, no_store=True)
        return self.send(204, b"", ".txt", head, no_store=True)

    def private_node(self, node):
        """A node of a structure-only layer (by the config, not by the map): its content is never sent."""
        layer = node.get("layer")
        raw = node.get("path")
        return layer in self.cfg.private_layers() or (isinstance(raw, str) and self.cfg.is_private(raw))

    def node_path(self, node):
        """Absolute path of a map node inside root, or None (no path, outside root, private)."""
        raw = node.get("path")
        if not isinstance(raw, str) or not raw or Path(raw).is_absolute() or self.cfg.is_private(raw):
            return None
        p = self.cfg.resolve(raw)  # resolves symlinks: a link out of root or into the private folder is refused
        if p is None or self.cfg.is_private(p.relative_to(self.cfg.root)):
            return None
        return p

    def file_text(self, nid):
        """{"id","path","text"} — only a node of the current map with a text file up to 200 KB inside root;
        403 for a node of a structure-only layer; otherwise None."""
        try:
            brain = json.loads((self.data_dir / "brain.json").read_text(encoding="utf-8"))
            node = next((n for n in brain.get("nodes", []) if n.get("id") == nid), None)
            if node is None:
                return None
            if self.private_node(node):
                return 403
            p = self.node_path(node)
            if p is None or Path(node["path"]).suffix.lower() not in TEXT_EXT or p.suffix.lower() not in TEXT_EXT:
                return None
            if not p.is_file() or p.stat().st_size > MAX_FILE:
                return None
            return {"id": nid, "path": node["path"], "text": p.read_text(encoding="utf-8", errors="replace")}
        except (OSError, ValueError):
            return None

    def activity(self):
        """{"now", "built", "active": [{"id", "mtime"}]} — map nodes whose file changed within ACTIVE_WINDOW_S; stat only, cached
        ACTIVE_CACHE_S. built — mtime of data/brain.json in seconds (0 — no file): the page notices a new build by it."""
        cached = getattr(self.server, "act_cache", None)
        mono = time.monotonic()
        if cached and mono - cached[0] < ACTIVE_CACHE_S:
            return cached[1]
        now = time.time()
        iso = lambda ts: datetime.fromtimestamp(ts).astimezone().isoformat(timespec="seconds")  # noqa: E731
        active = []
        bp = self.data_dir / "brain.json"
        try:
            built = int(bp.stat().st_mtime)
        except OSError:
            built = 0
        try:
            brain = json.loads(bp.read_text(encoding="utf-8"))
            nodes = brain.get("nodes", [])
        except (OSError, ValueError):
            nodes = []
        for n in nodes:
            if self.private_node(n) or n.get("kind") == "task":
                continue
            p = self.node_path(n)  # before any stat, as in file_text
            if p is None:
                continue
            try:
                mtime = p.stat().st_mtime
            except OSError:
                continue
            if now - mtime <= ACTIVE_WINDOW_S:
                active.append((mtime, n.get("id")))
        active.sort(key=lambda x: -x[0])
        body = json.dumps({"now": iso(now), "built": built, "active": [{"id": i, "mtime": iso(m)} for m, i in active[:ACTIVE_MAX]]},
                          ensure_ascii=False).encode()
        self.server.act_cache = (mono, body)
        return body

    # ---------- responses ----------

    def send_file(self, path, head, no_store=False):
        try:
            data = path.read_bytes() if path.is_file() else None
        except OSError:
            data = None
        if data is None:
            return self.not_found(head, no_store)
        self.send(200, data, path.suffix, head, no_store)

    def not_found(self, head, no_store=False):
        self.send(404, b"not found", ".txt", head, no_store)

    def send(self, code, body, ext, head, no_store=False):
        ctype = TYPES.get(ext, "text/plain")
        if not ctype.startswith("image/") or ext == ".svg":
            ctype += "; charset=utf-8"
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        if no_store:
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def deny(self):
        self.send(405, b"method not allowed", ".txt", head=False)

    def __getattr__(self, name):
        """Any method but GET/HEAD (POST, PUT, made up) — 405, not 501."""
        if name.startswith("do_"):
            return self.deny
        raise AttributeError(name)

    def log_request(self, code="-", size="-"):
        """One line to stderr, without the query."""
        sys.stderr.write(f"{self.log_date_time_string()} {self.command} {urlsplit(self.path).path} {code}\n")


def make_server(cfg, port=PORT, data_dir=DATA, host=HOST):
    """Server on host:port (127.0.0.1 by default) for the workspace of cfg; data_dir — for tests (a temporary map)."""
    handler = type("BoundHandler", (Handler,), {"data_dir": Path(data_dir), "cfg": cfg})
    return Server((host, port), handler)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--config", help="path to brain.config.json (default: $SBOS_CONFIG or ./brain.config.json)")
    p.add_argument("--port", type=int, help="port (default: from the config, else 8800)")
    p.add_argument("--tailscale", action="store_true", help="also listen on this Mac's Tailscale address (for a phone)")
    a = p.parse_args(argv)
    cfg = load_or_exit(a.config)
    port = a.port or cfg.port
    servers = [make_server(cfg, port)]
    if a.tailscale or cfg.tailscale:
        ts = tailscale_ip()
        if ts:
            servers.append(make_server(cfg, port, host=ts))
        else:
            sys.stderr.write("Second Brain OS: Tailscale not found or not connected — 127.0.0.1 only\n")
    for srv in servers:
        sys.stderr.write(f"Second Brain OS: http://{srv.server_address[0]}:{srv.server_address[1]}/\n")
    for srv in servers[1:]:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for srv in servers:
            srv.server_close()


if __name__ == "__main__":
    main()
