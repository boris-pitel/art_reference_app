$ErrorActionPreference='Stop'
$appFolder=Split-Path -Parent $PSScriptRoot
$status=Join-Path $appFolder 'output/dvd-playback-restart-status.json'
@{state='starting';updatedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content $status
try{
 $oldPid=12056
 $listener=Get-NetTCPConnection -LocalPort 4319 -State Listen
 $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid"
 if($listener.OwningProcess -ne $oldPid -or $proc.Name -ne 'node.exe' -or $proc.CommandLine -notmatch 'playback[\\/]service\.js'){throw 'Unexpected playback process; nothing stopped.'}
 $parentProc=Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)"
 if($parentProc.CommandLine -notmatch 'home-supervisor\.js'){throw 'Playback supervisor not verified; nothing stopped.'}
 $configPath=Join-Path $appFolder 'data/playback.json'
 $playerConfig=Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
 $playerConfig | Add-Member -NotePropertyName enableImageSubtitles -NotePropertyValue $true -Force
 [System.IO.File]::WriteAllText($configPath, ($playerConfig | ConvertTo-Json -Depth 8), (New-Object System.Text.UTF8Encoding($false)))
 Stop-Process -Id $oldPid
 for($attempt=0;$attempt -lt 30;$attempt++){
  Start-Sleep -Milliseconds 750
  $newListener=Get-NetTCPConnection -LocalPort 4319 -State Listen -ErrorAction SilentlyContinue
  if($newListener -and $newListener.OwningProcess -ne $oldPid){@{state='ready';pid=$newListener.OwningProcess;updatedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content $status;exit 0}
 }
 throw 'Playback has not restarted; inspect supervisor log.'
}catch{@{state='error';message=$_.Exception.Message}|ConvertTo-Json|Set-Content $status;exit 1}
