#!/bin/bash
set -euo pipefail
: "${CHROME_BIN:?Provide path to Chromium}"
node tests/smoke.mjs
python3 tests/suite.py
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
(cd "$root";node "$OLDPWD/tools/sign.mjs" init)
mcs -out:"$root/check.exe" tests/FrameworkMethods.cs
mcs -out:"$root/install.exe" tests/Portable.cs
echo "ecd4f5d12d98b1e913356f26ea9ec0388d412f9d60ae26ff7abbe2d978bf002a  release/BlackSwan_Team_Setup_5_5.exe" | sha256sum -c -
mcs -out:"$root/legacy.exe" tests/Legacy.cs
mono "$root/legacy.exe" release/BlackSwan_Team_Setup_5_5.exe "$root/base.exe"
for v in 5.6.4 5.6.5;do
 bash rollout/suite/build.sh "$v"
 b="$PWD/build/suite/$v"
 mono "$root/check.exe" "$b/TeamSetup.exe" "$b/BlackSwanTeam.exe"
 (cd "$root";node "$OLDPWD/tools/sign.mjs" prepare "$b/BlackSwanTeam.exe" "$b/TeamSetup.exe")
 mono "$root/install.exe" "$root/out/BlackSwan-Team-Setup-$v.exe" "$root/base.exe"
done
node tests/updates.mjs "$root" 5.6.4 5.6.5
python3 tests/startup.py "$root" 5.6.5
mkdir "$root/dry"
cp -r server rollout/suite/{upgrade.py,versions.json} "$root/update-public.pem" "$root/dry/"
python3 rollout/suite/rehearse.py "$root/dry" rollout/suite/prior/server
