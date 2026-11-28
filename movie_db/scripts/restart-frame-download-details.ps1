$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$statusPath = Join-Path $appFolder 'output/download-details-restart-status.json'
function Write-RestartStatus($state, $message, $newPid = $null) {
  @{ state=$state; message=$message; pid=$newPid; updatedAt=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $statusPath
}
try {
  Write-RestartStatus 'checking' 'Checking the existing Frame server.'
  $expectedPid = 68616
  $listener = @(Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction Stop)
  if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $expectedPid) { throw 'Frame process changed. Nothing was stopped.' }
  $existing = Get-CimInstance Win32_Process -Filter "ProcessId=$expectedPid"
  if ($existing.Name -ne 'node.exe' -or $existing.CommandLine -notmatch '(?:\s|"|^)server\.js(?:\s|"|$)') { throw 'Unexpected server process. Nothing was stopped.' }
  $downloads = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 20
  if ($downloads.local -ne $true -or $null -eq $downloads.configured) { throw 'The existing server was not recognized as Frame.' }
  if (@($downloads.jobs | Where-Object { $_.stage -in @('moving','registering','indexing','cleanup') }).Count) { throw 'A movie import is active. Nothing was stopped.' }
  Write-RestartStatus 'restarting' 'Loading the tested download-details fix.'
  Stop-Process -Id $expectedPid -ErrorAction Stop
  Wait-Process -Id $expectedPid -Timeout 10 -ErrorAction SilentlyContinue
  $env:PUBLIC_ORIGIN = 'https://movies.painterreference.com'
  $frame = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-download-details.log') -RedirectStandardError (Join-Path $appFolder 'output/server-download-details-error.log') -PassThru
  Write-RestartStatus 'starting' 'Waiting for Frame download film details to respond.' $frame.Id
  for ($attempt=0; $attempt -lt 60; $attempt++) {
    Start-Sleep -Milliseconds 750
    if ($frame.HasExited) { throw 'Frame exited during startup. Check output/server-download-details-error.log.' }
    try {
      $overview = Invoke-RestMethod -Uri 'http://127.0.0.1:4318/api/admin/overview' -TimeoutSec 3
      if ($null -ne $overview.validSessions) { Write-RestartStatus 'ready' 'Frame download film details is live.' $frame.Id; exit 0 }
    } catch { }
  }
  throw 'Frame is still starting. Inspect the server logs before retrying.'
} catch { Write-RestartStatus 'error' $_.Exception.Message; exit 1 }
