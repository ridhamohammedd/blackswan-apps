# PowerShell 7, Windows x64, .NET Framework, Node.js 24
param([string]$Version='5.6.5')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$out=Join-Path (Get-Location).Path ('build\'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out | Out-Null
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
function Compile([string[]]$Options){
 & $csc /nologo /optimize+ /platform:x64 /codepage:65001 @Options
 if($LASTEXITCODE){throw 'C# compilation failed'}
}
function Export-Resource($assembly,$name,$path){
 $s=$assembly.GetManifestResourceStream($name)
 if(!$s){throw "Missing $name"}
 $f=[IO.File]::Create($path)
 try{$s.CopyTo($f)}finally{$s.Dispose();$f.Dispose()}
}
function Write-UpdatedSource($File,$Search,$Replacement,$Target){
 $text=[IO.File]::ReadAllText((Resolve-Path $File).Path)
 if(!$text.Contains($Search)){throw "Missing build token in $File"}
 [IO.File]::WriteAllText($Target,$text.Replace($Search,$Replacement),[Text.UTF8Encoding]::new($false))
}
node tools/sign.mjs identity $Version "$out\identity.txt"
if($LASTEXITCODE){throw 'Invalid desktop version'}
$setup=(Resolve-Path 'release\BlackSwan_Team_Setup_5_5.exe').Path
if((Get-FileHash $setup).Hash -ne 'ECD4F5D12D98B1E913356F26EA9EC0388D412F9D60AE26FF7ABBE2D978BF002A'){throw 'Expected original setup'}
$base="$out\standard55.exe"
Export-Resource ([Reflection.Assembly]::LoadFile($setup)) standard55 $base
if((Get-FileHash $base).Hash -ne '0856AF4F2552C4833F81DBCA314BFB5E097637ACCAB67DBADEA1018A2933B7F0'){throw 'Unexpected desktop binary'}
$a=[Reflection.Assembly]::LoadFile($base)
Write-UpdatedSource 'desktop\Desktop.cs' 'AssemblyVersion("5.6.5.0")' ('AssemblyVersion("'+$Version+'.0")') "$out\Desktop.cs"
Write-UpdatedSource 'server\app.mjs' "const VERSION='5.6.5'" "const VERSION='$Version'" "$out\app.mjs"
$exe="$out\BlackSwanTeam.exe"
$opts=@('/target:winexe','/win32icon:installer\app.ico',"/out:$exe",'/r:System.IO.Compression.dll','/resource:desktop\startup-mark.png,startup-mark.png','/resource:docs\README.md,README.md',"/resource:$out\identity.txt,identity.txt","/resource:$out\app.mjs,app.mjs")
foreach($n in 'node.gz','WebView2Loader.dll','Node-LICENSE.rtf'){
 Export-Resource $a $n "$out\$n"
 $opts+="/resource:$out\$n,$n"
}
foreach($n in 'dashboard.mjs','restore.mjs','brand.png','trust.mjs','client.mjs','updates.mjs'){$opts+="/resource:server\$n,$n"}
Compile ($opts+@("$out\Desktop.cs",'desktop\ServerMode.cs'))
Write-UpdatedSource 'installer\Setup.cs' '@@DIGEST@@' (Get-FileHash $exe).Hash "$out\Setup.cs"
[IO.File]::WriteAllText("$out\Setup.cs",[IO.File]::ReadAllText("$out\Setup.cs").Replace("5.6.5.0","$Version.0"))
$rebuilt="$out\TeamSetup.exe"
Compile @('/target:winexe','/win32icon:installer\app.ico',"/out:$rebuilt","/resource:$exe,desktop56","$out\Setup.cs")
Compile @("/out:$out\FrameworkMethods.exe",'tests\FrameworkMethods.cs')
& "$out\FrameworkMethods.exe" $rebuilt $exe
if($LASTEXITCODE){throw 'Incompatible Windows string overload'}
Compile @("/out:$out\Verify.exe",'tests\Verify.cs')
& "$out\Verify.exe" $rebuilt "$out\fixture"
if($LASTEXITCODE){throw 'Installer verification failed'}
Compile @("/out:$out\Portable.exe",'tests\Portable.cs')
& "$out\Portable.exe" $rebuilt $base
if($LASTEXITCODE){throw 'Upgrade verification failed'}
Copy-Item $exe "$out\Desktop.template"
Copy-Item $rebuilt "$out\Setup.template"
Write-Host "Unsigned build templates only. Sign offline before distribution. Output: $out"
