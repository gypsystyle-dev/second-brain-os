"""Page guards (no browser): a removed sixth view does not come back — in code, markup or styles; the view chips in index.html
are exactly VIEWS of web/config.js; eight S.off switches and ten bisect cases; the old orange accent does not come back, --accent
in CSS and C.ACCENT/ACCENT_RGB in JS are one color; markup of the node panel and the phone menu, strip depth STRIP_DEPTH;
the "⋯" menu without FLY and WARP, the counters toast time TOAST_MS; one panel and strip markup for both platforms, no tips;
the orbit planet — web/planet.js under node (scripts/test_planet.mjs), dim links in orbit, a dense ocean."""
import re
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
# the words are built from parts so that the test does not match its own search
BANNED = ("dr" + "ill",)
NODE = shutil.which("node") or str(Path("~/.local/bin/node").expanduser())
OFF = ["bar", "labels", "bloom", "pulses", "hot", "damp", "focus", "snap"]


class TestWeb(unittest.TestCase):
    def test_no_removed_view(self):
        files = [*WEB.glob("*.js"), *WEB.glob("*.css"), WEB / "index.html", ROOT / "server.py", *(ROOT / "scripts").glob("*.py")]
        hits = [f"{f.relative_to(ROOT)}:{k}" for f in files
                for k, line in enumerate(f.read_text(encoding="utf-8").lower().splitlines(), 1) if any(w in line for w in BANNED)]
        self.assertEqual(hits, [])

    def test_five_views(self):
        html = (WEB / "index.html").read_text(encoding="utf-8")
        chips = re.findall(r'data-view="([^"]+)"', html)
        m = re.search(r"const VIEWS = \[([^\]]*)\]", (WEB / "config.js").read_text(encoding="utf-8"))
        views = re.findall(r'"([^"]+)"', m.group(1))
        self.assertEqual(len(chips), 5)
        self.assertEqual(chips, views)

    def cases(self):
        m = re.search(r"const CASES = \[(.*?)\n\];", (WEB / "bisect.js").read_text(encoding="utf-8"), re.S)
        return re.findall(r'^\s*\["(\w+)", \[', m.group(1), re.M)

    def test_off_switches(self):
        js = "".join(f.read_text(encoding="utf-8") for f in WEB.glob("*.js"))
        has = set(re.findall(r'S\.off\.has\("(\w+)"\)', js))
        # the case name is always in the bisect.js table too — check only the switch itself
        self.assertEqual([k for k in OFF if k not in has], [])

    def test_bisect_cases(self):
        self.assertEqual(self.cases(), ["base", *OFF, "all"])

    def test_no_orange(self):
        files = [WEB / "style.css", WEB / "config.js", WEB / "favicon.svg", ROOT / "docs" / "icon.svg"]
        old = ("ff7a1a", "255, 122, 26")
        hits = [f"{f.relative_to(ROOT)}:{w}" for f in files for w in old if w in f.read_text(encoding="utf-8").lower()]
        self.assertEqual(hits, [])

    def test_accent_sync(self):
        css = re.search(r"--accent:\s*(#[0-9a-fA-F]{6})\s*;", (WEB / "style.css").read_text(encoding="utf-8")).group(1)
        js = (WEB / "config.js").read_text(encoding="utf-8")
        acc = re.search(r'ACCENT:\s*"(#[0-9a-fA-F]{6})"', js).group(1)
        rgb = re.search(r'ACCENT_RGB:\s*"([^"]+)"', js).group(1)
        self.assertEqual(css.lower(), acc.lower())
        self.assertEqual(rgb, ", ".join(str(int(acc[i:i + 2], 16)) for i in (1, 3, 5)))

    def test_nav_markup(self):
        # one markup for both platforms — the #b-nav panel, the #b-toast toast, #bar = the strip only
        html = (WEB / "index.html").read_text(encoding="utf-8")
        for i in ("b-nav", "n-back", "n-open", "n-copy", "n-fly", "n-x", "n-more", "b-menu", "b-toast", "b-strip"):
            self.assertIn(f'id="{i}"', html)
        # removed ids are built from parts so that the test does not match a grep for them
        for i in ("head", "node", "idle", "tip", "open", "copy", "fly", "x", "back", "shape"):
            self.assertNotIn(f'id="b-{i}"', html)
        line = lambda i: next(l for l in html.splitlines() if f'id="{i}"' in l)
        self.assertNotIn("m-only", line("b-nav"))
        self.assertNotIn("m-only", line("b-toast"))
        self.assertIn("m-only", re.search(r'<button id="n-more"[^>]*>', html).group(0))
        css = (WEB / "style.css").read_text(encoding="utf-8")
        lift = re.search(r"--strip-lift:\s*(\d+)px", css)
        self.assertIsNotNone(lift)
        # the strip lift — one number in CSS and in C.STRIP_LIFT (barH in views.js)
        js = re.search(r"STRIP_LIFT:\s*(\d+)", (WEB / "config.js").read_text(encoding="utf-8"))
        self.assertEqual(lift.group(1), js.group(1))

    def test_no_tips(self):
        # the hint.js tips are gone on both platforms
        js = "".join(f.read_text(encoding="utf-8") for f in WEB.glob("*.js"))
        self.assertNotIn("TIPS" + "_", js)
        self.assertNotIn("start" + "Hint", js)
        self.assertNotIn("TIP" + "_HOLD_MS", (WEB / "config.js").read_text(encoding="utf-8"))

    def test_strip_depth_const(self):
        m = re.search(r"STRIP_DEPTH:\s*\[([^\]]*)\]", (WEB / "config.js").read_text(encoding="utf-8"))
        d = [float(x) for x in m.group(1).split(",")]
        self.assertEqual(len(d), 4)
        self.assertEqual((d[0], d[-1]), (1, 0))

    def test_phone_menu_items(self):
        # the "⋯" menu — #b-menu markup (index.html) and the items bar.js builds: no FLY and no WARP
        html = (WEB / "index.html").read_text(encoding="utf-8")
        menu = re.search(r'<div class="b-menu" id="b-menu">(.*?)\n    </div>', html, re.S).group(1)
        self.assertNotIn("FLY", menu)
        self.assertNotIn("WARP", menu)
        bar = (WEB / "bar.js").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r'"m-(?:fly|warp)"', bar), [])

    def test_toast_const(self):
        self.assertRegex((WEB / "config.js").read_text(encoding="utf-8"), r"TOAST_MS:\s*\d+")

    def test_enter_opens_file(self):
        lines = (WEB / "nav.js").read_text(encoding="utf-8").splitlines()
        self.assertTrue(any('"Enter"' in l and "n-open" in l for l in lines))
        self.assertFalse(any('"ArrowUp"' in l and '"Enter"' in l for l in lines))

    def test_planet(self):
        if not Path(NODE).is_file():
            self.skipTest("no node")
        r = subprocess.run([NODE, str(ROOT / "scripts" / "test_planet.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_orbit_quiet(self):
        # on the planet every link is a chord through the ocean: orbit links are dimmer than the dimmest bundles of circle
        lk = re.search(r"LINK_K:\s*\{([^}]*)\}", (WEB / "config.js").read_text(encoding="utf-8")).group(1)
        k = {m[0]: float(m[1]) for m in re.findall(r"(\w+):\s*([\d.]+)", lk)}
        self.assertLess(k["orbit"], k["circle"])

    def test_ocean_alpha(self):
        alpha = float(re.search(r"OCEAN:\s*\{[^}]*alpha:\s*([\d.]+)", (WEB / "config.js").read_text(encoding="utf-8")).group(1))
        self.assertGreaterEqual(alpha, 0.7)


if __name__ == "__main__":
    unittest.main()
