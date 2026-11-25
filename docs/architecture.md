# Architecture

```
workspace (root of brain.config.json, read-only)
  ├─ scripts/build_brain.py  ──► data/brain.json   (+ node scripts/layout_flat.mjs: positions of the links view)
  └─ scripts/build_panels.py ──► data/panels.json
       run by scripts/open.sh (on open) and scripts/rebuild.sh (launchd, every refresh_minutes)
                     │
  server.py (127.0.0.1:<port>, with --tailscale also the Tailscale address)
                     │
  web/index.html ─► vendor/d3.min.js + gl.js (ES modules, three.js r170, marked 12.0.2 — all in web/vendor/)
```

No frameworks and no build step: Python 3.12 stdlib for the scripts and the server, plain ES modules in the browser,
no CDN at runtime, no cookies, no logins, no third-party scripts.

## Server

| Route | Answer |
|---|---|
| `/` | `web/index.html` |
| `/web/*` | static files of `web/` (no `..`) |
| `/data/brain.json`, `/data/panels.json` | the data, `no-store` |
| `/api/file` (`id=<node>`) | `{id, path, text}` of a text file of the current map, up to 200 KB, inside `root`; a node of a structure-only layer — 403; anything else — 404 |
| `/api/activity` | `{now, built, active: [{id, mtime}]}` — map files changed in the last 15 minutes (stat only, 3 s cache); `built` — mtime of `brain.json`, the page reloads the graph when it changes |
| `/api/perf-log?d=<json>` | diagnostics from a phone (`?perf&bisect`), appended to `data/perf-device.jsonl` — the only write |

Rules: GET and HEAD only (others — 405); clients only from `127.0.0.0/8` and Tailscale `100.64.0.0/10` (local Wi-Fi — 403);
paths are resolved inside `root` with symlinks followed, a link out of `root` or into a private folder is refused;
`X-Content-Type-Options: nosniff` and a strict `Content-Security-Policy` on every answer.

## Privacy by construction

- A structure-only folder is listed by names (`os.scandir`), never opened: no note, no text, no activity, no panels.
- The server checks the layer against the config on every request, not only the map.
- `data/` is generated and ignored by git.
