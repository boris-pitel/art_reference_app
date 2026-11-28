$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$expectedPid = 47460
$listener = @(Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction Stop)
if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $expectedPid) { throw 'Frame process changed. Nothing was stopped.' }
if ((Get-Process -Id $expectedPid).ProcessName -ne 'node') { throw 'Unexpected server process.' }
$downloads = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 20
if ($downloads.local -ne $true -or $null -eq $downloads.configured) { throw 'Existing server was not recognized as Frame.' }
if (@($downloads.jobs | Where-Object { $_.stage -in @('moving','registering','indexing','cleanup') }).Count) { throw 'A movie import is active. Nothing was stopped.' }
Stop-Process -Id $expectedPid -ErrorAction Stop
Wait-Process -Id $expectedPid -Timeout 10 -ErrorAction SilentlyContinue
$env:PUBLIC_ORIGIN = 'https://movies.painterreference.com'
$frame = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-local-phrase-search.log') -RedirectStandardError (Join-Path $appFolder 'output/server-local-phrase-search-error.log') -PassThru
Set-Content -LiteralPath (Join-Path $appFolder 'output/server-local-phrase-search-pid.txt') -Value $frame.Id

