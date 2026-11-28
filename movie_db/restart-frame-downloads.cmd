@echo off
cd /d "%~dp0"
set "PUBLIC_ORIGIN=https://movies.painterreference.com"
node scripts\restart-frame-downloads.js
if errorlevel 1 pause
