"""Views and orbit (no browser): VIEWS order, the start view is links, the orbit is a sphere only — no torus, no shape toggle,
no T key; localStorage keys carry the sbos- prefix; the layer ring order comes from brain.json, not from a constant."""
import re
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
ORDER = ["links", "rings", "orbit", "areas", "circle"]


def read(name):
    return (WEB / name).read_text(encoding="utf-8")


class ViewsTest(unittest.TestCase):
    def test_order(self):
        m = re.search(r"const VIEWS = \[([^\]]*)\]", read("config.js"))
        self.assertEqual(re.findall(r'"([^"]+)"', m.group(1)), ORDER)
        self.assertEqual(re.findall(r'data-view="([^"]+)"', read("index.html")), ORDER)

    def test_start_view_is_links(self):
        self.assertIn("view: VIEWS[0],", read("state.js"))  # the default in code, with an empty localStorage too
        self.assertRegex(read("index.html"), r'<span class="view on" data-view="links">')
        self.assertNotRegex(read("state.js") + read("gl.js"), r'stored\("[^"]*view')  # the start view is never restored from storage

    def test_sphere_only(self):
        # words built from parts so that the test does not match itself
        banned = ("to" + "rus", "Tor" + "us", "TOR" + "US", "b-" + "shape", "toggle" + "Shape", "S." + "shape", "Key" + "T", "gyp" + "sy-os-")
        hits = [f"{f.name}:{w}" for f in [*WEB.glob("*.js"), *WEB.glob("*.css"), WEB / "index.html"]
                for w in banned if w in f.read_text(encoding="utf-8")]
        self.assertEqual(hits, [])

    def test_storage_prefix(self):
        js = "".join(f.read_text(encoding="utf-8") for f in WEB.glob("*.js"))
        keys = re.findall(r'(?:stored|store)\(\s*"([^"]+)"', js) + re.findall(r'FOLD_KEY = "([^"]+)"', js)
        self.assertTrue(keys)
        self.assertEqual([k for k in keys if not k.startswith("sbos-")], [])

    def test_layers_from_brain(self):
        cfg = read("config.js")
        self.assertIn("const LAYERS = [];", cfg)
        self.assertIn("LAYERS.splice(0, LAYERS.length, ...(brain.layers || []))", read("gl.js"))
        self.assertNotRegex(read("layouts.js"), r'layer === "core"')


if __name__ == "__main__":
    unittest.main()
