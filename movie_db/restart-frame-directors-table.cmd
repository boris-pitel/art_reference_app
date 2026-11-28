@echo off
echo Loading Frame's indexed directors table.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\restart-frame-directors-table.ps1"
pause
