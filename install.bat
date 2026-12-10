@echo off
setlocal
title tintZ - ChemDraw Color Picker Installer

echo ============================================================
echo   tintZ - ChemDraw Color Picker Add-in Installer (Windows)
echo ============================================================
echo.

if not exist "%~dp0install.ps1" (
    echo [ERROR] Could not find install.ps1 next to this file.
    echo Make sure you extracted the ZIP file first ^(Right-click ZIP -^> Extract All...^)
    echo before double-clicking install.bat.
    echo.
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set EXITCODE=%ERRORLEVEL%

echo.
if %EXITCODE% EQU 0 (
    echo Done! Close and reopen ChemDraw, then open: Add-ins -^> Color Picker
) else (
    echo Installation failed ^(exit code %EXITCODE%^). See the message above.
)
echo.
pause
exit /b %EXITCODE%
