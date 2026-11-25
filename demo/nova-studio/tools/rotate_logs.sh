#!/bin/sh
# Gzip logs older than 30 days in ./logs (if the folder exists).
set -eu
logs="$(cd "$(dirname "$0")/.." && pwd)/logs"
[ -d "$logs" ] || { echo "no logs folder"; exit 0; }
find "$logs" -name "*.log" -mtime +30 -exec gzip {} \;
echo "rotated: $logs"
