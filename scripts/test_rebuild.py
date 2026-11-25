"""scripts/rebuild.sh and scripts/install.py: a temporary workspace, the real builders; a failure — a stand-in builder."""
import os
import plistlib
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from testkit import DEMO_CONFIG, w, workspace  # noqa: E402

SCRIPT = HERE / "rebuild.sh"


def env(**extra):
    e = {k: v for k, v in os.environ.items() if k not in ("SBOS_CONFIG", "CLAUDE_PROJECT_DIR")}
    e.update(extra)
    return e


class RebuildTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name).resolve()
        self.cfg = workspace(self.base)
        self.out, self.log = self.base / "data", self.base / "logs" / "build.log"
        self.brain = self.out / "brain.json"

    def tearDown(self):
        self.tmp.cleanup()

    def run_sh(self, **extra):
        e = env(**{"SBOS_CONFIG": str(self.cfg), "OUT": str(self.out), "LOG": str(self.log), "PY": sys.executable,
                   "SBOS_NODE": "/nonexistent", **extra})
        return subprocess.run(["/bin/zsh", str(SCRIPT)], capture_output=True, text=True, env=e, timeout=120)

    def lines(self):
        return self.log.read_text(encoding="utf-8").splitlines()

    def age(self, path, s):
        t = time.time() - s
        os.utime(path, (t, t))

    def test_build_skip_touch(self):
        p = self.run_sh()
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertTrue(self.brain.is_file() and (self.out / "panels.json").is_file())
        self.assertRegex(self.lines()[-1], r"^\d{4}-\d\d-\d\d \d\d:\d\d · graph rebuilt \(\d+ nodes\) · panels ok · \d+\.\ds$")
        self.age(self.brain, -60)  # brain.json is "newer" than every file — the second run leaves the graph alone
        before = self.brain.stat().st_mtime
        p = self.run_sh()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("· no changes · panels ok ·", self.lines()[-1])
        self.assertEqual(self.brain.stat().st_mtime, before)
        self.age(self.base / "ws" / "TASKS.md", -120)  # an edited file is a reason to rebuild
        p = self.run_sh()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("graph rebuilt", self.lines()[-1])
        self.assertEqual(len(self.lines()), 3)
        self.assertEqual(sorted(x.name for x in self.out.iterdir()), ["brain.json", "panels.json"])  # no .tmp

    def test_failed_builder_keeps_old(self):
        self.assertEqual(self.run_sh().returncode, 0)
        old = self.brain.read_bytes()
        bad = w(self.base / "bad.py", "import sys\nopen(sys.argv[-1], 'w').write('{broken')\nprint('it broke', file=sys.stderr)\nsys.exit(3)\n")
        self.age(self.brain, 60)  # the workspace is newer — the graph is rebuilt
        p = self.run_sh(BRAIN=str(bad))
        self.assertEqual(p.returncode, 3)
        self.assertEqual(self.brain.read_bytes(), old)
        self.assertFalse((self.out / "brain.json.tmp").exists())
        self.assertIn("graph: error (exit 3) it broke · panels ok", self.lines()[-1])

    def test_missing_config(self):
        p = self.run_sh(SBOS_CONFIG=str(self.base / "nope.json"))
        self.assertEqual(p.returncode, 2)
        self.assertIn("no brain.config.json", p.stderr)

    def test_old_python(self):
        fake = w(self.base / "py", "#!/bin/sh\nif [ \"$1\" = -V ]; then echo 'Python 3.9.6'; exit 0; fi\nexit 1\n")
        fake.chmod(0o755)
        p = self.run_sh(PY=str(fake))
        self.assertEqual(p.returncode, 2)
        self.assertIn("brew install python@3.12", p.stderr)


class InstallTest(unittest.TestCase):
    def run_py(self, *args, home):
        return subprocess.run([sys.executable, str(HERE / "install.py"), *args], capture_output=True, text=True, env=env(HOME=home))

    def test_check(self):
        with tempfile.TemporaryDirectory() as h:
            p = self.run_py("--check", "--config", str(DEMO_CONFIG), home=h)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        for word in ("python", "node", "config", "root", "layers", "core", "private", "port"):
            self.assertRegex(p.stdout, rf"(?m)^\s*{word}\s")
        self.assertIn("./nova-studio — exists", p.stdout)

    def test_check_no_config(self):
        with tempfile.TemporaryDirectory() as h:
            p = self.run_py("--check", "--config", str(Path(h) / "nope.json"), home=h)
        self.assertEqual(p.returncode, 1)
        self.assertIn("no brain.config.json", p.stdout)

    def test_check_fallback(self):
        with tempfile.TemporaryDirectory() as h:
            p = subprocess.run([sys.executable, str(HERE / "install.py"), "--check"], cwd=h, capture_output=True, text=True, env=env(HOME=h))
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertRegex(p.stdout, r"(?m)^config\s+demo \(fallback\)$")
        self.assertIn("using the demo (demo/brain.config.json)", p.stderr)

    def test_launchd_dry_run_and_install(self):
        with tempfile.TemporaryDirectory() as h:
            dest = Path(h) / "Library/LaunchAgents/com.second-brain-os.build.plist"
            p = self.run_py("--launchd", "--dry-run", "--config", str(DEMO_CONFIG), home=h)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertFalse(dest.exists())
            self.assertIn(f"<string>{HERE.parent}/scripts/rebuild.sh</string>", p.stdout)
            self.assertIn(f"<string>{h}/Library/Logs/second-brain-os-build.log</string>", p.stdout)
            self.assertNotIn("{{", p.stdout)
            p = self.run_py("--launchd", "--config", str(DEMO_CONFIG), home=h)
            self.assertEqual(p.returncode, 0, p.stderr)
            pl = plistlib.loads(dest.read_bytes())
            self.assertEqual((pl["Label"], pl["StartInterval"]), ("com.second-brain-os.build", 600))
            self.assertEqual(pl["EnvironmentVariables"]["SBOS_CONFIG"], str(DEMO_CONFIG))
            self.assertIn("launchctl bootstrap gui/$(id -u)", p.stdout)
            p = self.run_py("--uninstall", home=h)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertFalse(dest.exists())
            self.assertIn("launchctl bootout gui/$(id -u)", p.stdout)

    def test_template_has_no_paths(self):
        text = (HERE.parent / "launchd" / "com.second-brain-os.build.plist").read_text()
        self.assertNotIn("/" + "Users/", text)
        for k in ("{{REPO}}", "{{HOME}}"):
            self.assertIn(k, text)


if __name__ == "__main__":
    unittest.main()
