$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$listener = Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction Stop
if ($listener.OwningProcess -ne 60488) { throw 'Frame process changed. Nothing was stopped.' }
$oldFrame = Get-CimInstance Win32_Process -Filter 'ProcessId=60488'
if ($oldFrame.Name -ne 'node.exe' -or $oldFrame.CommandLine -notmatch '(?:\s|"|^)server\.js(?:\s|"|$)') { throw 'Unexpected server process. Nothing was stopped.' }
$downloads = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 30
if ($downloads.local -ne $true -or $null -eq $downloads.configured) { throw 'Existing server was not recognized as Frame.' }
if (@($downloads.jobs | Where-Object { $_.stage -in @('moving','registering','indexing','cleanup') }).Count) { throw 'A download import is active. Nothing was stopped.' }
Stop-Process -Id 60488 -ErrorAction Stop
Wait-Process -Id 60488 -Timeout 10 -ErrorAction SilentlyContinue
$env:PUBLIC_ORIGIN = 'https://movies.painterreference.com'
$frame = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-jellyfin.log') -RedirectStandardError (Join-Path $appFolder 'output/server-jellyfin-error.log') -PassThru
Write-Output ('Frame with Jellyfin started. PID: ' + $frame.Id)
