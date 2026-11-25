# Code map

What lives where and who calls it. One page — WebGL on three.js; the data comes from two Python builders.

## Python

| File | Responsibility | Called by |
|---|---|---|
| `scripts/config.py` | `brain.config.json`: `load(path) -> Config` (validation, root, ordered layers, warnings for unknown keys), `Config.iter_nodes()` -> `(layer, kind, relpath, area)` (`~/` and `/` globs outside root), `is_private`, `resolve`, `abspath`; no root config -> the demo with one stderr line; `python3 scripts/config.py` prints the root | builders, server, `install.py`, `rebuild.sh`, `open.sh` |
| `scripts/common.py` | `mtime`, atomic `dump_json`, `frontmatter`, task `cards` | builders |
| `scripts/build_brain.py` | config -> nodes, links (wikilinks, markdown links, tasks, private tree, areas) -> `data/brain.json`; then `layout_flat.mjs` (`find_node`: `$SBOS_NODE`, `PATH`, Homebrew, nvm) | `rebuild.sh`, `open.sh`, by hand |
| `scripts/layout_flat.mjs` | node: positions of the links view into `brain.json` (same `web/flat.js` as the page) | `build_brain.py` |
| `scripts/build_panels.py` | `data/panels.json`: today, recent, open tasks, skills | `rebuild.sh`, `open.sh` |
| `server.py` | read-only server (routes — `architecture.md`) | `open.sh`, by hand |
| `scripts/install.py` | `--check` (python, node, config, root, layers with entries per layer), `--launchd [--dry-run]` (plist from `launchd/com.second-brain-os.build.plist` with `{{REPO}}`, `{{HOME}}`, `{{PYTHON}}`, `{{CONFIG}}`, `{{INTERVAL}}` filled in), `--uninstall` | by hand |
| `scripts/rebuild.sh` | rebuild job: the graph only when a file under `root` is newer than `brain.json`, the panels always; atomic; one log line per run; checks Python ≥ 3.12 | launchd |
| `scripts/open.sh` | rebuild, start the server if needed, open the page in the default browser | by hand |
| `scripts/probe_select.mjs` | headless Chrome over CDP: the cost of selecting a node (`--url …/?perf [--mobile]`), or `--shots <dir>` — start view, view order, the `T` key, a screenshot of every view and the credit check (`--no-hud` hides the `?perf` indicator, for `docs/screenshot-links.png`) | by hand, `test_probe.py` |
| `scripts/test_planet.mjs` | node: `web/planet.js` on synthetic areas — caps on the sphere without overlaps, land share, density, coasts, the tree crown, determinism, time on 1100 nodes | `test_web.py` |
| `scripts/make_showcase.py` | a made-up studio of ~1850 files (~2050 nodes, links shaped as folder trees) in `demo/showcase/` (git-ignored) for screenshots and recordings; `--live` keeps touching a file every 15–45 s so ACTIVITY and pulses move; config — `demo/showcase.config.json` | by hand |
| `scripts/testkit.py`, `scripts/test_*.py` | unit tests (`python3 -m unittest discover -s scripts -p 'test_*.py'`) | — |

## Page modules

Dependencies go one way: config -> state -> scene -> labels -> layouts -> views -> pulses -> sel -> files -> nav -> bar -> input -> gl
(`hint`, `perf` sit next to `config`; `planet` is imported by `layouts` only; `bisect` is loaded by `gl` only with `?perf&bisect`; `views` <-> `bar` is a tolerated cycle — calls only after load).

| Module | Responsibility |
|---|---|
| `web/config.js` | the constants block `C`, `VIEWS` (`links, rings, orbit, areas, circle`; keys 1–5, start — `VIEWS[0]`), `LAYERS` and `PRIVATE` (filled from `brain.json` by `gl.load`), shapes, small helpers |
| `web/state.js` | the shared state `S`, `localStorage` helpers (keys `sbos-*`), the leaves rule `visible` |
| `web/scene.js` | renderer, cameras, OrbitControls, bloom, shaders, scene objects, focus highlight, the planet ocean (`setOcean`) |
| `web/labels.js` | guides and view labels (ring labels colored by layer index, private — red), node labels, isolation, the tip |
| `web/flat.js` | the links layout shared with the builder |
| `web/planet.js` | `planetLayout(items, links, opts)`: continents by area on the orbit sphere (spanning forest over the area's links, balloon layout, leaf sub-fans by province, coasts towards linked areas), no DOM or state |
| `web/layouts.js` | layouts: links (3D simulation, dragging), orbit (planet, `S.caps`), rings (first layer = inner ring), circle, areas |
| `web/views.js` | canvas size, fit, view transitions (the ocean fades in and out on entering and leaving orbit), FLY TO, auto-rotation |
| `web/pulses.js` | pulses along links, the agent pulse (`/api/activity`), map reload on a new build, the ACTIVITY panel feed |
| `web/sel.js` | selection state and FLY TO a node |
| `web/files.js` | OPEN viewer (private layer — "structure only"), search, debug entry `?select=` |
| `web/md.js` | markdown for OPEN: frontmatter table, `[[links]]` to nodes, raw HTML escaped |
| `web/nav.js` | arrows along the links of the selected node, history, `Enter` = OPEN |
| `web/bar.js` | node panel `#b-nav` (OPEN hidden for private layers), links strip `#b-strip`, "⋯" menu, toast |
| `web/input.js` | mouse, touch, keys (1–5 views, `L` leaves, `/` and `⌘K` search, arrows), toolbar |
| `web/panels.js` | side columns from `panels.json`, clock, SYNC, the ACTIVITY block, folding |
| `web/hint.js` | `say(text)` -> toast |
| `web/perf.js`, `web/bisect.js` | `?perf` profiler and HUD, on-device bisect |
| `web/gl.js` | entry point: load, header and chips, phone tabs, `window.__os` hooks with `?perf`, the frame |
| `web/index.html`, `web/style.css` | markup (the credit line `#credit`) and styles (phone — `@media (max-width: 900px)`) |
| `web/vendor/` | three.js r170, d3 7.9.0, marked 12.0.2 |
| `web/manifest.json`, `web/icons/`, `docs/icon.svg` | "Add to Home Screen": name Second Brain OS / SBOS, icons rendered from `docs/icon.svg` |

## Run and check

```bash
python3 scripts/build_brain.py && python3 scripts/build_panels.py   # ./brain.config.json -> data/*.json
python3 server.py                                                    # http://127.0.0.1:8800
python3 -m unittest discover -s scripts -p 'test_*.py'
SBOS_PROBE=1 python3 -m unittest scripts.test_probe                  # the probe in headless Chrome
node scripts/probe_select.mjs --url 'http://127.0.0.1:8800/?perf' --shots shots/ [--mobile] [--no-hud]
```
