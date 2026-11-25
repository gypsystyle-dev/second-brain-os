# Data model

The builders read the workspace named in `brain.config.json` (see `config.md`) and write two files to `data/` (not in git).
All paths in them are relative to `root`; there are no absolute paths.

## brain.json — `scripts/build_brain.py`

```json
{
 "built": "2026-11-03T18:00:00",
 "name": "nova-studio",
 "root": "./nova-studio",
 "layers": ["core", "skills", "tools", "memory", "apps", "work", "private"],
 "private": ["private"],
 "nodes": [{"id": "wiki/index.md", "kind": "memory", "label": "index.md", "alias": null, "area": "memory",
            "layer": "memory", "path": "wiki/index.md", "note": "Index", "changed": "2026-11-03", "degree": 9,
            "x": 12.3, "y": -4.1, "z": 7.0}],
 "links": [{"s": "wiki/index.md", "t": "wiki/pricing.md", "type": "wikilink"}],
 "layout": {"version": 1, "ticks2d": 194, "ticks3d": 194, "ms": 99}
}
```

| Field | Meaning |
|---|---|
| `layers` | ring order (the key order of the config); the page reads it instead of a constant |
| `private` | structure-only layers: no note, no OPEN, red |
| node `id` | the path relative to `root`; task cards — `tasks#<anchor>`; areas — `area:<name>` |
| node `kind` | shape (see `config.md`); the first file of the first layer is `root` |
| node `note` | `description` of the frontmatter or the first text line (max 160 chars); specs (`kind: run`) — `status · title`; private — empty |
| node `alias` | first item of the frontmatter `aliases`, used as the label |
| node `degree` | links that are not `parent` |
| link `type` | `wikilink`, `mdlink`, `anchor` (card → tasks file), `parent` (node → area, folder → file) |
| `x, y, z`, `layout` | positions of the links view from `scripts/layout_flat.mjs` (node); without node the page lays out itself |

The province of a node on the orbit planet (`sub`, a leaf sub-fan of its continent) is not written to `brain.json`: the page
computes it (`layouts.js layoutPlanet`) as the second segment of the node `id`, the sub-folder right after the area folder
(`wiki/ux/x.md` -> `ux`); an `id` shorter than three segments (`wiki/index.md`) and nodes without `path` (areas) get `""`.

## panels.json — `scripts/build_panels.py`

| Field | Meaning |
|---|---|
| `today` | up to 20 files changed today: `{id, label, layer, time}` |
| `recent` | the last 14 days, one row per day with changes: `{date, count, files: [{id, label}] (up to 8)}` |
| `tasks` | open cards of every `tasks` file: `{id, anchor, title, text}` |
| `skills` | nodes of kind `skill`: `{id, name}` (name — frontmatter `name` or the folder) |

Private layers never appear in `panels.json`. The ACTIVITY block of the page is live: it shows what `/api/activity`
returns (map files changed in the last 15 minutes).
