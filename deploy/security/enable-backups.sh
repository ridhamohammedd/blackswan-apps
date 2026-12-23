#!/bin/bash
# Accept only plain KEY=value lines in a root-controlled config. Never source it as code.
set -euo pipefail
umask 077
[[ $EUID == 0 ]] || exit 1
cd /etc/blackswan
[[ -s backup.env && -s restic-password ]] || { echo 'Supply backup.env and restic-password first.'; exit 1; }
chmod 600 backup.env restic-password
while IFS='=' read -r name value || [[ -n $name ]]; do
 case "$name" in
  RESTIC_REPOSITORY|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_DEFAULT_REGION|RESTIC_PASSWORD_FILE) export "$name=$value" ;;
  ''|'#'*) ;;
  *) echo 'Unexpected setting in backup.env'; exit 1;;
 esac
done < backup.env
[[ $RESTIC_REPOSITORY == s3:https://* && $RESTIC_PASSWORD_FILE == /etc/blackswan/restic-password ]] || exit 1
case "${1:-}" in
 new) restic init ;;
 existing) restic snapshots ;;
 *) echo 'Specify new or existing.'; exit 1 ;;
esac
systemctl start blackswan-backup.service
systemctl enable --now blackswan-backup.timer
