# Hooks

- Before commit: `tools/check_links.py` must pass ([[system/review]]).
- After a token change: `tools/export_tokens.py` refreshes [[apps/orbit-kit/tokens]].
- On a new inbox file: `tools/watch_inbox.py` prints a reminder to run [[skills/ingest/SKILL]].
