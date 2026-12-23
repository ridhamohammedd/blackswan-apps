#!/bin/bash
set -euo pipefail
umask 077
base=${BS_BACKUP_SOURCE:-/var/lib/blackswan/backups}
state=${BS_BACKUP_STATE:-/var/lib/blackswan-health}
mkdir -p "$state"
latest=$(find "$base" -mindepth 1 -maxdepth 1 -type d -name 'snapshot-*' -mmin -90 -printf '%f\n' | LC_ALL=C sort | tail -1)
[[ -n $latest && -f "$base/$latest/manifest.json" ]] || { echo 'No recent snapshot.'; exit 1; }
# Capture catalogued EXEs alongside the closed database snapshot.
releases="${base%/*}/releases/team-v1"
[[ -d "$releases" ]] || { echo 'Missing desktop release store.'; exit 1; }
restic backup --tag blackswan --exclude '*.partial' "$base/$latest" "$releases"
restic forget --tag blackswan --group-by tags --keep-daily 30 --keep-weekly 13 --keep-monthly 12 --prune
if [[ ! -e $state/checked || $(find "$state" -name checked -mtime +28 -print) ]]; then
 restic check
 work=$(mktemp -d)
 trap 'rm -rf "$work"' EXIT
 restic restore latest --tag blackswan --target "$work"
 python3 - "$work" <<'PY'
import json,sqlite3,sys,pathlib,hashlib,re
root=pathlib.Path(sys.argv[1])
manifest,=root.rglob('manifest.json')
names=json.loads(manifest.read_text())['files']
if 'profiles.db' not in names:raise SystemExit(1)
for name in names:
 p=manifest.parent/name
 if p.parent!=manifest.parent or not p.is_file():raise SystemExit(1)
 with sqlite3.connect(p.as_uri()+'?mode=ro',uri=True) as db:
  if db.execute('PRAGMA quick_check').fetchone()!=('ok',):raise SystemExit(1)
releases=manifest.parents[2]/'releases/team-v1'
with sqlite3.connect((manifest.parent/'profiles.db').as_uri()+'?mode=ro',uri=True) as db:
 for (sha,) in db.execute('SELECT sha FROM desktop_builds'):
  if not re.fullmatch('[a-f0-9]{64}',sha):raise SystemExit(1)
  file=releases/(sha+'.exe')
  if file.is_symlink():raise SystemExit(1)
  with file.open('rb') as stream:
   if hashlib.file_digest(stream,'sha256').hexdigest()!=sha:raise SystemExit(1)
PY
 touch "$state/checked"
fi
touch "$state/last"
