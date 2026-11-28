$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$listener = Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction Stop
if ($listener.OwningProcess -ne 63120) { throw 'Frame process changed. Nothing was stopped.' }
if ((Get-Process -Id 63120).ProcessName -ne 'node') { throw 'Unexpected server process.' }
$downloads = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 15
if ($downloads.local -ne $true -or $null -eq $downloads.configured) { throw 'Existing server was not recognized as Frame.' }
if (@($downloads.jobs | Where-Object { $_.stage -in @('moving','registering','indexing','cleanup') }).Count) { throw 'An import is active. Let it finish before restarting.' }
Stop-Process -Id 63120 -ErrorAction Stop
Wait-Process -Id 63120 -Timeout 10 -ErrorAction SilentlyContinue
$env:PUBLIC_ORIGIN = 'https://movies.painterreference.com'
$frame = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-accounts.log') -RedirectStandardError (Join-Path $appFolder 'output/server-accounts-error.log') -PassThru
Write-Output ('Frame accounts loaded. PID: ' + $frame.Id)





