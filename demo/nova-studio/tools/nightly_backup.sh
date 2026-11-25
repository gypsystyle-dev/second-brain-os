#!/bin/sh
# Copy the workspace to the backup folder (default: ./backup next to it), keep seven copies.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
dest=${BACKUP_DIR:-$root/../backup}
mkdir -p "$dest"
stamp=$(date +%Y-%m-%d)
tar -czf "$dest/nova-$stamp.tgz" -C "$root" --exclude private .
ls -1t "$dest"/nova-*.tgz | tail -n +8 | xargs rm -f
echo "backup: $dest/nova-$stamp.tgz"
