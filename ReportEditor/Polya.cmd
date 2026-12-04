@echo off
setlocal
cd /d "%~dp0"
if exist "release\win-unpacked\Polya.exe" (
  start "" "release\win-unpacked\Polya.exe" %*
  exit /b 0
)
if exist "node_modules\electron\dist\electron.exe" if exist "dist\index.html" (
  start "" "node_modules\electron\dist\electron.exe" "%~dp0." %*
  exit /b 0
)
echo Install Polya from release\Polya-Setup-1.0.2-x64.exe or run npm ci and npm run dev.
pause
exit /b 1
