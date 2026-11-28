$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$listener = Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    if ($listener.OwningProcess -ne 44164) { throw 'Frame process has changed. Nothing was stopped.' }
    $serverProcess = Get-Process -Id 44164
    if ($serverProcess.ProcessName -ne 'node') { throw 'Unexpected server process. Nothing was stopped.' }
    $status = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 15
    if ($status.local -ne $true -or $null -eq $status.configured -or $null -eq $status.jobs) { throw 'Existing server was not recognized as Frame.' }
    if (@($status.jobs | Where-Object { $_.stage -in @('moving','registering','indexing','cleanup') }).Count) { throw 'A download import is active. Please let it finish first.' }
    Stop-Process -Id 44164 -ErrorAction Stop
    Wait-Process -Id 44164 -Timeout 10 -ErrorAction SilentlyContinue
}
$env:PUBLIC_ORIGIN = 'https://movies.painterreference.com'
$newServer = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-title-sort.log') -RedirectStandardError (Join-Path $appFolder 'output/server-title-sort-error.log') -PassThru
Write-Output ('Frame restarted. PID: ' + $newServer.Id)
Write-Output 'Refresh Frame to load Categories and the updated title sorting.'
