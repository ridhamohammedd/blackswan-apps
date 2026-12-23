@echo off
setlocal DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
pushd "%~dp0" || exit /b 1
"engine\node.exe" "finish.mjs"
if errorlevel 1 (
 echo No release approved. Read the error above. Keep all existing signing files.
 pause
 popd
 exit /b 1
)
echo Open the Ready-5.6.5 folder beside this script.
pause
popd
