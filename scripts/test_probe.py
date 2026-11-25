"""Probe of selecting a node: syntax of scripts/probe_select.mjs and web/perf.js — always;
a probe run in headless Chrome — only with SBOS_PROBE=1 and Chrome present (a server in a thread on a free port, a copy of data/)."""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
import config  # noqa: E402
import server  # noqa: E402
from testkit import DEMO_CONFIG  # noqa: E402

NODE = shutil.which("node") or str(Path("~/.local/bin/node").expanduser())
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
STEPS = ["idle", "select-leaf", "fly-leaf", "deselect", "select-hub", "fly-hub", "idle-sel", "cand-next x3", "enter", "deselect",
         "tap", "drag"]  # 9 tap, 10 drag — through the pointer, CDP events


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ProbeTest(unittest.TestCase):
    def test_node_check(self):
        if not Path(NODE).is_file():
            self.skipTest("no node")
        for f in (HERE / "probe_select.mjs", ROOT / "web" / "perf.js"):
            r = subprocess.run([NODE, "--check", str(f)], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, f"{f.name}: {r.stderr}")

    def test_probe_end_to_end(self):
        if os.environ.get("SBOS_PROBE") != "1" or not Path(CHROME).is_file() or not Path(NODE).is_file():
            self.skipTest("only with SBOS_PROBE=1, Chrome and node present")
        src = ROOT / "data"
        if not (src / "brain.json").is_file():
            self.skipTest("no data/brain.json")
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            data.mkdir()
            for name in ("brain.json", "panels.json"):
                if (src / name).is_file():
                    shutil.copy2(src / name, data / name)
            srv = server.make_server(config.load(DEMO_CONFIG), 0, data)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            runs = {}
            try:  # both profiles — desktop and --mobile
                for prof in ("desktop", "mobile"):
                    out = Path(tmp) / f"probe-{prof}.json"
                    r = subprocess.run([NODE, str(HERE / "probe_select.mjs"), "--url", f"http://127.0.0.1:{srv.server_address[1]}/?perf",
                                        "--cdp-port", str(free_port()), "--window", "1500", "--out", str(out)]
                                       + (["--mobile"] if prof == "mobile" else []),
                                       capture_output=True, text=True, timeout=600)
                    self.assertEqual(r.returncode, 0, f"{prof}: {r.stderr}")
                    runs[prof] = json.loads(out.read_text(encoding="utf-8"))["steps"]
            finally:
                srv.shutdown()
                srv.server_close()
        for prof, steps in runs.items():
            with self.subTest(prof=prof):
                self.check_steps(steps, prof)

    def check_steps(self, steps, prof):
        self.assertEqual([s["name"] for s in steps], STEPS)
        for s in steps:
            self.assertGreater(s["frames"], 0, s["name"])
            self.assertIsInstance(s["max_ms"], (int, float), s["name"])
            for k in ("recalc_n", "recalc_ms", "programs", "geometries", "strip"):  # GPU and DOM counters
                self.assertIsInstance(s[k], (int, float), f'{s["name"]}: {k}')
        # a tap (mouse and finger) on a node does not warm the simulation or recompute the position buffers; a drag does
        tap, drag = steps[-2], steps[-1]
        self.assertEqual(tap["sim_ticks"], 0, tap)
        self.assertEqual(tap["sync_n"], 0, tap)
        self.assertIsNotNone(tap["ret"], "the tap selected nothing")
        if prof == "desktop":  # a finger never drags nodes — on --mobile step 10 turns the camera, the simulation stays still
            self.assertGreater(drag["sim_ticks"], 0, drag)
        self.assertIsInstance(tap["max_ms"], (int, float))
        # a candidate change moves the camera, and after each of the three the pair "selected + candidate" is in the free part of the canvas
        cn = steps[STEPS.index("cand-next x3")]
        self.assertIs(cn["cam_moved"], True, cn)
        self.assertEqual(cn["pair_in"], "3/3", cn)
        # a flight to the hub from rest — C.FLY_MS 1100 ± 50 ms
        fh = steps[STEPS.index("fly-hub")]
        self.assertIsNotNone(fh["fly_ms"], fh)
        self.assertLessEqual(abs(fh["fly_ms"] - 1100), 50, fh)
        sys.stderr.write(f'\nprobe {prof}: tap max_ms {tap["max_ms"]}, sim_ticks {tap["sim_ticks"]}; drag sim_ticks {drag["sim_ticks"]}; '
                         f'cam_moved {cn["cam_moved"]}, pair_in {cn["pair_in"]} {cn["pair_xy"]}; fly_ms {fh["fly_ms"]}\n')


if __name__ == "__main__":
    unittest.main()
