#!/bin/bash
# One-time staging of optional units on the existing Team host.
set -euo pipefail
cd -- "$(dirname -- "$0")"
[[ $EUID == 0 && ${1:-} == --stage ]] || { echo 'Use sudo bash install-ops.sh --stage after host review.'; exit 1; }
for tool in restic python3 curl systemctl; do command -v "$tool" >/dev/null; done
python3 -c 'import hashlib; assert hasattr(hashlib,"file_digest")'
[[ -f /etc/blackswan.env && -d /var/lib/blackswan/releases/team-v1 ]] || { echo 'Review paths against Team 5.6.1 first.'; exit 1; }
units=(blackswan-{backup,monitor}.{service,timer})
for target in /opt/blackswan-ops "${units[@]/#//etc/systemd/system/}"; do
 [[ ! -e "$target" && ! -L "$target" ]] || { echo "Review existing $target before upgrading."; exit 1; }
done
if [[ ! -d /etc/blackswan ]]; then install -d -m 0750 -o root -g blackswan /etc/blackswan; fi
install -d -m 0750 /opt/blackswan-ops
install -m 0750 backup.sh monitor.sh enable-backups.sh /opt/blackswan-ops/
install -m 0644 "${units[@]}" /etc/systemd/system/
systemctl daemon-reload
echo 'Units staged only. Configure encryption and alerts before starting the timers.'
