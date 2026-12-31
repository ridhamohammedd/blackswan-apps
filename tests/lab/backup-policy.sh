#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export BS_BACKUP_SOURCE="$tmp/backups" BS_BACKUP_STATE="$tmp/state"
mkdir -p "$tmp/backups" "$tmp/releases/team-v1" "$tmp/bin"
cat >"$tmp/bin/restic" <<'STUB'
#!/bin/bash
echo "$1" >> "$BS_BACKUP_STATE/actions"
if [[ $1 == backup ]];then printf '{"message_type":"summary","snapshot_id":"%064d"}\n' 1;fi
STUB
chmod 700 "$tmp/bin/restic"
export PATH="$tmp/bin:$PATH"
if bash deploy/security/backup.sh 2>/dev/null; then exit 1; fi
test -f "$tmp/state/failed"
mkdir "$tmp/backups/snapshot-synthetic"
touch "$tmp/backups/snapshot-synthetic/manifest.json" "$tmp/state/checked"
BS_PRUNE_RESTIC=0 bash deploy/security/backup.sh
test "$(cat "$tmp/state/actions")" = backup
BS_PRUNE_RESTIC=1 bash deploy/security/backup.sh
test "$(tail -1 "$tmp/state/actions")" = forget
echo 'PASS missing snapshot failure marker, remote prune disabled by default and opt-in invocation with simulated restic'
