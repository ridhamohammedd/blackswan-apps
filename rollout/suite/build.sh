set -e
command -v mcs >/dev/null
v=${1:-5.6.5}
src=.
if [[ $v == 5.6.4 ]]; then src=rollout/suite/prior; fi
d=build/suite/$v
mkdir -p "$d"
rm -f "$d/identity.txt"
node tools/sign.mjs identity "$v" "$d/identity.txt"
sed "s/5\.6\.5\.0/$v.0/g;s/runtime-5-6-0-team/runtime-${v//./-}-team/g" desktop/Desktop.cs > "$d/Desktop.cs"
sed "s/runtime-5-6-0-team/runtime-${v//./-}-team/g" desktop/ServerMode.cs > "$d/ServerMode.cs"
sed "s/const VERSION='5.6.[35]'/const VERSION='$v'/" "$src/server/app.mjs" > "$d/app.mjs"
opts=()
for n in node.gz Node-LICENSE.rtf WebView2Loader.dll; do opts+=("-resource:rollout/suite/base/$n,$n"); done
for n in dashboard.mjs restore.mjs brand.png trust.mjs client.mjs updates.mjs; do opts+=("-resource:$src/server/$n,$n"); done
mcs -optimize+ -platform:x64 -target:winexe -r:System.IO.Compression -r:System.Drawing -r:System.Windows.Forms -win32icon:installer/app.ico "-out:$d/BlackSwanTeam.exe" "-resource:$d/identity.txt,identity.txt" -resource:desktop/startup-mark.png,startup-mark.png -resource:docs/README.md,README.md "-resource:$d/app.mjs,app.mjs" "${opts[@]}" "$d/"*.cs
hash=$(sha256sum "$d/BlackSwanTeam.exe"|cut -c1-64|tr a-f A-F)
sed "s/5\\.6\\.5\\.0/$v.0/g;s/@@DIGEST@@/$hash/g" installer/Setup.cs > "$d/Setup.build"
mcs -optimize+ -platform:x64 -target:winexe -r:System.Windows.Forms -r:Microsoft.CSharp -win32icon:installer/app.ico "-out:$d/TeamSetup.exe" "-resource:$d/BlackSwanTeam.exe,desktop56" "$d/Setup.build"
