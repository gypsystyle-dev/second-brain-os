# brain.config.json

One JSON file tells the builders which files of your workspace become the graph and how they are grouped. Nothing about
your folders lives in the code.

Where it is looked up: `--config PATH`, else `$SBOS_CONFIG`, else `./brain.config.json` (the repo root).
`brain.config.json` in the repo root is the owner's file and is ignored by git. Without it (and without `--config` or
`$SBOS_CONFIG`) the builders, the server and `install.py --check` use the demo and print one line to stderr:
`Second Brain OS: no brain.config.json in the repo root — using the demo (demo/brain.config.json). Follow INSTALL.md to set up your workspace.`
A file named by `--config` or `$SBOS_CONFIG` that does not exist is an error: `Second Brain OS: no brain.config.json — run the install guide (INSTALL.md)`, exit 2.

## Example (the demo workspace)

```json
{
  "name": "nova-studio",
  "root": "./demo/nova-studio",
  "port": 8800,
  "refresh_minutes": 10,
  "tailscale": false,
  "skip": [".git", "node_modules", "dist", ".DS_Store"],
  "layers": {
    "core":    { "glob": ["AGENTS.md", "README.md", "*.md", "system/**/*.md"], "kind": "file" },
    "skills":  { "glob": ["skills/*/SKILL.md"], "kind": "skill" },
    "tools":   { "glob": ["tools/**/*.py", "tools/**/*.sh", "tools/**/*.mjs"], "kind": "routine" },
    "memory":  { "glob": ["memory/**/*.md", "wiki/**/*.md"], "kind": "memory" },
    "apps":    { "glob": ["apps/*/**"], "kind": "file", "area": "folder" },
    "work":    { "tasks": "TASKS.md", "glob": ["specs/*.md"], "kind": "run" },
    "private": { "dir": "private", "structure_only": true }
  }
}
```

`demo/brain.config.json` is the same file with `"root": "./nova-studio"`, because `root` is relative to the config file.

## Top-level keys

| Key | Default | Meaning |
|---|---|---|
| `name` | `workspace` | shown in `brain.json` and `panels.json` |
| `root` | `.` | the workspace folder: relative to the config file, absolute, or `~/…`. `brain.json` keeps it as written, except that an absolute root under the home folder is written as `~/…` |
| `port` | `8800` | server port; `server.py --port N` overrides it |
| `refresh_minutes` | `10` | interval of the launchd rebuild job (`scripts/install.py --launchd`) |
| `tailscale` | `false` | also listen on this Mac's Tailscale address (same as `server.py --tailscale`) |
| `skip` | `.git node_modules dist .DS_Store` | a file under a folder with one of these names is left out |
| `layers` | — (required) | ordered object: key order = ring order in the rings view, inside out |

An unknown key prints a warning to stderr and is ignored.

Prefer a relative root (relative to the config file): brain.json keeps root as written, so an absolute root puts your home path into the data.

refresh_minutes is used only by install.py --launchd; omit it when auto-refresh is off.

## Layer vocabulary

| Layer | What goes in it |
|---|---|
| `core` | root rules and root-level markdown |
| `skills` | SKILL.md folders |
| `tools` | scripts, hooks |
| `memory` | agent memory, notes, wiki, journals |
| `apps` | project folders, one area per folder |
| `work` | task cards (`tasks`) and specs |
| `private` | structure only |

Default ring order (inside → out): core, skills, tools, memory, apps, work, private — the key order of the example; keep it unless the owner asks otherwise.

A layer may have only `tasks` and no `glob` (for example `"work": { "tasks": "TODO.md", "kind": "run" }`).

## Layers

| Key | Meaning |
|---|---|
| `glob` | list of patterns relative to `root` (Python `pathlib` glob, `**` allowed; a pattern ending in `**` means every file below); a pattern starting with `~/` or `/` is taken as is, outside `root` |
| `kind` | node shape: `file`, `run`, `memory`, `journal`, `routine`, `task`, `skill`, `dir`, `area`, `root` |
| `area` | absent — the area of every node is the layer name; `"folder"` — the first folder after the literal prefix of the pattern (`apps/atlas-landing/README.md` → area `atlas-landing`) |
| `tasks` | a markdown file with task cards `- [ ] **Title** — text … ^anchor`; every card becomes a node `tasks#anchor` (kind `task`) linked to the file and to the `[[wikilinks]]` in its text. The file itself belongs to this layer, even if an earlier glob matches it |
| `dir` + `structure_only: true` | a private folder: walked by names only (`os.scandir`), file contents are never opened. Nodes get kind `dir` or `file`, an empty note, the file name as label. The server answers 403 for them and the page hides OPEN |

Patterns outside the workspace: a pattern that starts with `~/` (the home folder) or `/` is expanded as is, not
relative to `root`. Use it for files that live outside the workspace, such as the agent's global skills:
`"skills": { "glob": ["skills/*/SKILL.md", "~/.claude/skills/*/SKILL.md"], "kind": "skill" }`. The `path` of such a
node in `brain.json` keeps the `~/` prefix (`~/.claude/skills/x/SKILL.md`), never the expanded home path. The server
opens files inside `root` only, so OPEN answers "not found" for these nodes.

Rules:

- The first layer that matches a file owns it; a file is never in two layers.
- There is no "other" area: a file no layer matches is not in the graph.
- Files inside a structure-only folder are never matched by other layers' globs.
- The first file of the first layer becomes the root node (the hub in the center of the rings, circle and areas views);
  in the demo that is `AGENTS.md`.
- Areas of structure-only layers are red; ring labels take the palette color by layer index.

## Links

- `[[wikilinks]]`: a path from `root` with or without `.md` (a folder means its `README.md`), or a file name that is unique in the map.
- Markdown links `[text](relative/path.md)` to files inside `root`.
- Task card → tasks file and → the wikilinks in the card text.
- Inside a private folder: folder → file.
- Every node is also linked to its area node (`parent`). Nodes with a single link are "leaves" and hidden by default (`L`).

## Server API

- `GET /api/file?id=<node id>` — `{id, path, text}` of a text file of the map (403 for the private layer).
- `GET /api/activity` — map files changed in the last 15 minutes and the build time of `brain.json`.
- `GET /api/perf-log?d=<json>` — diagnostics from a phone, appended to `data/perf-device.jsonl`.

Details and access rules — `architecture.md`.
