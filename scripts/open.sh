#!/bin/sh
# Open Second Brain OS: rebuild the data, start the server if it is not running, open the page in the default browser.
cd "$(dirname "$0")/.." || exit 1
PY=${PY:-python3}
PORT=$("$PY" -c 'import sys; sys.path.insert(0, "scripts"); from config import load_or_exit; print(load_or_exit().port)') || exit 2
LOGDIR=${TMPDIR:-/tmp}
"$PY" scripts/build_brain.py >"$LOGDIR/second-brain-os-build.log" 2>&1
"$PY" scripts/build_panels.py >>"$LOGDIR/second-brain-os-build.log" 2>&1
if ! curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  nohup "$PY" server.py >"$LOGDIR/second-brain-os-server.log" 2>&1 &
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.3; done
fi
open "http://127.0.0.1:$PORT/"
