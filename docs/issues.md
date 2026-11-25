# Issue drafts — good first issues

Drafts written before publication (29 Oct 2026). On the day the repository
goes public, review each one against the code as it is then, drop what no
longer applies, and create the survivors as GitHub Issues with the label
`good first issue`. Each one is meant to take a newcomer one to three hours
and touch one or two files.

What stays with the maintainer and is not offered as an issue: the graph
builder (`scripts/build_brain.py`), the privacy stop-list and the
structure-only private layer, and the Origin texts.

---

## 1. Config preset: Obsidian vault

A ready `brain.config.json` for a plain Obsidian vault (notes at the root,
`.obsidian/` skipped, attachments as leaves). Add it as
`docs/presets/obsidian.json` and one paragraph in `docs/config.md` under a
new "Presets" heading. Check: `python3 scripts/build_brain.py --config
docs/presets/obsidian.json` on a small vault builds without warnings.

## 2. Config preset: Cursor / Codex workspace

Same as above for a workspace that keeps rules and memory in `.cursor/` or
`.codex/` folders. File `docs/presets/cursor.json`, paragraph in
`docs/config.md`.

## 3. Config preset: Goose

Same for a Goose setup (`.goosehints`, its skills folder). File
`docs/presets/goose.json`.

## 4. Auto-refresh on Linux

`scripts/install.py --launchd` installs a macOS launchd job. Add a
`--cron` (or `--systemd`) option that writes the equivalent for Linux,
with the same `refresh_minutes` from the config. Keep macOS behaviour
unchanged. Update the step in `INSTALL.md` that mentions launchd.

## 5. Windows: open and rebuild scripts

`scripts/open.sh` and `scripts/rebuild.sh` are POSIX shell. Add
PowerShell equivalents (`open.ps1`, `rebuild.ps1`) and a line in
`INSTALL.md` saying which one to use.

## 6. Light theme by system setting

The page is dark only. Add a light palette under
`@media (prefers-color-scheme: light)` in `web/style.css` using the same
colour tokens, so nothing changes on dark systems. Check all five views and
the node panel.

## 7. Node label clipped in the orbit view on phones

Known bug: in the orbit view on a phone-width screen the label of the
selected node is cut at the edge. Start in `web/labels.js` (`lblBox`).
Expected: the label stays inside the viewport, moved rather than clipped.

## 8. Kind glyphs in the node panel

The node panel shows the kind as a word. Add a small inline SVG glyph per
kind (file, skill, routine, memory, run) next to it, in `web/panels.js`;
glyphs live in `web/icons/`. Monochrome, 16 px, no external files.

## 9. INSTALL.md in another language

One issue per language: Spanish, German, Portuguese, French. Translate
`INSTALL.md` to `docs/install.<lang>.md`, keep the step numbering
(`## 1.` … `## 5.`) and all commands unchanged, and add a link line at the
top of `INSTALL.md`.
