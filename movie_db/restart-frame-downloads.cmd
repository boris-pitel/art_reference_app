@echo off
cd /d "%~dp0"
set "PUBLIC_ORIGIN=https://kinolantern.com"
node scripts\restart-frame-downloads.js
if errorlevel 1 pause
