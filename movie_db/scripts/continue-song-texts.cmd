@echo off
rem Continues turning the songs into text. Close this window to stop; it picks up where it left off.
cd /d "%~dp0.."
node --no-warnings scripts\song-text.mjs
pause
