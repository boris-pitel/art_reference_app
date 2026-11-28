@echo off
echo Restarting Frame to enable the director-search fix.
echo If access is denied, close this window and right-click this file, then choose Run as administrator.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\restart-frame-director-lookup.ps1"
pause
