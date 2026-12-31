#!/bin/bash
set -euo pipefail
umask 077
base=${BS_BACKUP_SOURCE:-/var/lib/blackswan/backups}
state=${BS_BACKUP_STATE:-/var/lib/blackswan-health}
mkdir -p "$state"
trap 'touch "$state/failed"' ERR
latest=$(find "$base" -mindepth 1 -maxdepth 1 -type d -name 'snapshot-*' -mmin -90 -printf '%f\n' | LC_ALL=C sort | tail -1)
[[ -n $latest && -f "$base/$latest/manifest.json" ]] || { echo 'No recent snapshot.'; touch "$state/failed"; exit 1; }
# Capture catalogued EXEs alongside the closed database snapshot.
releases="${base%/*}/releases/team-v1"
[[ -d "$releases" ]] || { echo 'Missing desktop release store.'; touch "$state/failed"; exit 1; }
# Pin the rehearsal to this run even when other hosts share the repository.
snapshot=$(restic backup --json --tag blackswan --exclude '*.partial' "$base/$latest" "$releases" | python3 -c '
import json,re,sys
sid,=[r["snapshot_id"] for r in map(json.loads,sys.stdin) if r.get("message_type")=="summary"]
if not re.fullmatch("[a-f0-9]{64}",sid):raise SystemExit(1)
print(sid)')

if [[ ! -e $state/checked || $(find "$state" -name checked -mtime +28 -print) ]]; then
 restic check
 work=$(mktemp -d)
 trap 'rm -rf "$work"' EXIT
 restic restore "$snapshot" --target "$work"
 python3 - "$work" <<'PY'
import json,sqlite3,sys,pathlib,hashlib,re
root=pathlib.Path(sys.argv[1])
manifest,=root.rglob('manifest.json')
names=json.loads(manifest.read_text())['files']
if not isinstance(names,list) or not all(isinstance(n,str) and re.fullmatch(r'(profiles|campaigns|client-[a-f0-9-]{36})\.db',n) for n in names):raise SystemExit(1)
if 'profiles.db' not in names or len(set(names))!=len(names) or set(names)!={p.name for p in manifest.parent.glob('*.db')}:raise SystemExit(1)
for name in names:
 p=manifest.parent/name
 if p.parent!=manifest.parent or p.is_symlink() or not p.is_file() or p.stat().st_size<100:raise SystemExit(1)
 with sqlite3.connect(p.as_uri()+'?mode=ro',uri=True) as db:
  if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' LIMIT 1").fetchone():raise SystemExit(1)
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
if [[ ${BS_PRUNE_RESTIC:-0} == 1 ]]; then restic forget --tag blackswan --group-by tags --keep-daily 30 --keep-weekly 13 --keep-monthly 12 --prune; fi
touch "$state/last"
