@echo off
setlocal DisableDelayedExpansion
set "CERERA_BUILD="
if exist "%~dp0release\active-build.txt" (
    for /f "usebackq delims=" %%B in (`findstr /R /X /C:"build-[0-9A-Za-z.-]*" "%~dp0release\active-build.txt"`) do set "CERERA_BUILD=%%B"
)
set "CERERA_APP_DIR=%~dp0release\Cerera-win32-x64"
if defined CERERA_BUILD set "CERERA_APP_DIR=%~dp0release\%CERERA_BUILD%\Cerera-win32-x64"
set "CERERA_APP_EXE=%CERERA_APP_DIR%\Cerera.exe"

if not exist "%CERERA_APP_EXE%" (
    echo Cerera.exe was not found in the release folder.
    echo Run npm run package:win from the Cerera folder to rebuild it.
    pause
    exit /b 1
)

start "" /D "%CERERA_APP_DIR%" "%CERERA_APP_EXE%"
if errorlevel 1 (
    echo Windows could not start Cerera.exe.
    pause
    exit /b 1
)
exit /b 0
