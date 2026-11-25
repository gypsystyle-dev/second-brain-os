# Second Brain OS

A 3D dashboard of your workspace for AI agents (Claude Code and others):
your files, notes, memory, skills, tools, tasks and projects as one living
graph — with the agent's activity pulsing through it.

![Second Brain OS — links view](docs/screenshot-links.png)

- Five views: links cloud, rings by layer, planet (areas as continents), areas, circle.
- Walks the graph with arrows, opens any note in place, hides leaves.
- A `private` layer that is shown by structure only — never read.
- Local only: Python 3.12 + a browser. Nothing leaves your machine.
- Optional: Node for an instant layout, Tailscale for your phone.

## Setup

Clone the repository, open it in your agent (Claude Code: `claude` in the
folder) and say:

    set up Second Brain OS — follow INSTALL.md

The agent checks the environment, asks three questions and builds the
config. To see it before setting up: `python3 scripts/build_brain.py
--config demo/brain.config.json && python3 scripts/build_panels.py
--config demo/brain.config.json && python3 server.py --config
demo/brain.config.json` → http://127.0.0.1:8800.

## Showcase

A bigger, made-up workspace for screenshots and recordings — invented data, not a template, never committed:
`python3 scripts/make_showcase.py --live` (writes `demo/showcase/`, ~1850 files, then keeps the activity moving), then
build and serve with `--config demo/showcase.config.json`.

## Manual

`docs/config.md` — the config schema. `docs/CODEMAP.md` — where the code is.
`docs/decisions.md` — why things are the way they are.

## License

MIT — see LICENSE. Third-party components keep their own licenses:
three.js (MIT), marked (MIT), d3 (ISC), see web/vendor/.

A request, not a condition: if you build on this or show it somewhere,
say where it came from —

    Second Brain OS by Gypsy Style · https://gypsystyle.art
