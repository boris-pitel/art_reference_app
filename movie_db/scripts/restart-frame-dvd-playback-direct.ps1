$ErrorActionPreference='Stop'
$appFolder=Split-Path -Parent $PSScriptRoot
$status=Join-Path $appFolder 'output/dvd-playback-restart-direct-status.json'
try{
 $mediaProcess=Get-Process -Id 12056
 if($mediaProcess.ProcessName -ne 'node' -or $mediaProcess.StartTime.ToUniversalTime() -gt [DateTime]::Parse('2026-11-22T00:00:00Z').ToUniversalTime()){throw 'Playback process identity changed; nothing stopped.'}
 $configPath=Join-Path $appFolder 'data/playback.json'
 $playerConfig=Get-Content -Raw -LiteralPath $configPath|ConvertFrom-Json
 $playerConfig|Add-Member -NotePropertyName enableImageSubtitles -NotePropertyValue $true -Force
 [System.IO.File]::WriteAllText($configPath,($playerConfig|ConvertTo-Json -Depth 8),(New-Object System.Text.UTF8Encoding($false)))
 Stop-Process -Id 12056
 @{state='restarting';updatedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content $status
 for($attempt=0;$attempt -lt 25;$attempt++){
  Start-Sleep -Milliseconds 750
  try{$response=Invoke-WebRequest 'http://127.0.0.1:4319/watch/24' -UseBasicParsing -TimeoutSec 3
   if($response.StatusCode -eq 200){@{state='ready';updatedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content $status;exit 0}
  }catch{}
 }
 throw 'Playback restart needs inspection.'
}catch{@{state='error';message=$_.Exception.Message}|ConvertTo-Json|Set-Content $status;exit 1}
