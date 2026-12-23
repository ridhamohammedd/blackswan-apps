#!/bin/bash
set -euo pipefail
state=/var/lib/blackswan-health
mkdir -p "$state"
status=''
if ! curl -fsS --max-time 8 -H "Host: ${BLACKSWAN_PUBLIC_URL#https://}" http://127.0.0.1:8788/blackswan-team-status | grep -Fx BlackSwan-Team/5.6 >/dev/null; then status+=' Backend unavailable.'; fi
if ! systemctl is-active --quiet caddy; then status+=' Proxy inactive.'; fi
if (( $(df -P /var/lib/blackswan | awk 'END{print $5+0}') >= 85 )); then status+=' Disk usage at least 85 percent.'; fi
if [[ -z $(find /var/lib/blackswan/backups -maxdepth 2 -name manifest.json -mmin -90 -print -quit 2>/dev/null) ]]; then status+=' Local backup overdue.'; fi
if [[ -z $(find "$state" -name last -mmin -1800 -print -quit) ]]; then status+=' External backup missing or overdue.'; fi
if [[ -z $status ]]; then rm -f "$state/problem"; exit 0; fi
echo "BlackSwan:$status" >&2
if [[ ${BLACKSWAN_ALERT_URL:-} == https://* && ( ! -e $state/problem || $(cat "$state/problem") != "$status" || -n $(find "$state" -name problem -mmin +360 -print) ) ]]; then
 python3 - "$status" <<'PY'
import os,sys,json,http.client,urllib.parse
url=urllib.parse.urlsplit(os.environ['BLACKSWAN_ALERT_URL'])
c=http.client.HTTPSConnection(url.hostname,url.port,timeout=10)
c.request('POST',url.path+('?'+url.query if url.query else ''),json.dumps({'text':'BlackSwan:'+sys.argv[1]}),{'Content-Type':'application/json'})
if c.getresponse().status//100!=2:raise SystemExit(1)
PY
 echo "$status" >"$state/problem"
fi
exit 1
