@echo off
setlocal
title tintZ - ChemDraw Color Picker Uninstaller

echo ============================================================
echo   tintZ - ChemDraw Color Picker Add-in Uninstaller (Windows)
echo ============================================================
echo.

if not exist "%~dp0uninstall.ps1" (
    echo [ERROR] Could not find uninstall.ps1 next to this file.
    echo.
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1" %*
set EXITCODE=%ERRORLEVEL%

echo.
if %EXITCODE% EQU 0 (
    echo Done! Restart ChemDraw to complete removal.
) else (
    echo Uninstall failed ^(exit code %EXITCODE%^). See the message above.
)
echo.
pause
exit /b %EXITCODE%
