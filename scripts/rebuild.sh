#!/bin/zsh
# Data rebuild, run by launchd every N minutes (scripts/install.py --launchd) or by hand.
# The graph (data/brain.json) is rebuilt only if a file under the workspace root is newer than brain.json (or there is
# no brain.json); the panels (data/panels.json) on every run. Writes are atomic: to a temporary file next to it, then mv;
# if a builder fails, the temporary file is removed and the old one stays. One log line per run.
#   SBOS_CONFIG=… OUT=… LOG=… PY=… zsh scripts/rebuild.sh     (defaults: ./brain.config.json, data/ of the repo)
set -euo pipefail
zmodload zsh/datetime
cd "$(dirname "$0")/.."
REPO=$PWD
OUT=${OUT:-$REPO/data}
LOG=${LOG:-$HOME/Library/Logs/second-brain-os-build.log}
PY=${PY:-python3}
BRAIN=${BRAIN:-$REPO/scripts/build_brain.py}   # BRAIN, PANELS — builder stand-ins for tests
PANELS=${PANELS:-$REPO/scripts/build_panels.py}
export PYTHONDONTWRITEBYTECODE=1
if ! "$PY" -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null; then
  print -r -- "Second Brain OS: needs Python 3.12 or newer ($PY is $("$PY" -V 2>&1 || print missing)) — brew install python@3.12" >&2
  exit 2
fi
ROOT=$("$PY" scripts/config.py) || exit 2   # prints the hint when there is no brain.config.json
mkdir -p "$OUT" "${LOG:h}"
t0=$EPOCHREALTIME
code=0

# builder -> tmp -> mv
run() {  # run <builder> <file>; builder output goes to $said, exit code to $rc
  local tmp="$2.tmp"
  rc=0; said=$("$PY" "$1" --out "$tmp" 2>&1) || rc=$?
  if (( rc == 0 )) && [[ -s $tmp ]]; then mv -f "$tmp" "$2"
  else rm -f "$tmp"; (( rc )) || rc=1; fi
}
last() { local -a l=("${(@f)said}"); print -r -- "${l[-1]:-}"; }   # the builder's last line goes to the log on error

if [[ ! -e $OUT/brain.json ]] || [[ -n $(find "$ROOT" \( -name .git -o -name node_modules -o -name __pycache__ \) -prune -o -newer "$OUT/brain.json" -print -quit 2>/dev/null) ]]; then
  run "$BRAIN" "$OUT/brain.json"
  if (( rc )); then code=$rc; graph="graph: error (exit $rc) $(last)"
  else n=${${said#*nodes }%% *}; graph="graph rebuilt ($n nodes)"; fi
else
  graph="no changes"
fi

run "$PANELS" "$OUT/panels.json"
if (( rc )); then (( code )) || code=$rc; panels="panels: error (exit $rc) $(last)"; else panels="panels ok"; fi

sec=$(printf '%.1f' $(( EPOCHREALTIME - t0 )))
print -r -- "$(strftime '%Y-%m-%d %H:%M' $EPOCHSECONDS) · $graph · $panels · ${sec}s" >> "$LOG"
exit $code
