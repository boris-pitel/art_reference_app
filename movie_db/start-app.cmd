@echo off
cd /d "%~dp0"
echo Movie Library: http://127.0.0.1:4318/
echo Keep this window open while using the app. Press Ctrl+C to stop.
node server.js
pause
