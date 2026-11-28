$ErrorActionPreference='Stop'
$appFolder=Split-Path -Parent $PSScriptRoot
$log=Join-Path $appFolder 'output/gateway-install.log'
Start-Transcript -Path $log -Force
try {
 $node=(Get-Command node).Source
 foreach($privateFile in @('data/gateway/tunnel-v2','data/gateway/lightsail.pem','data/playback.json')) {
  $privatePath=Join-Path $appFolder $privateFile
  $acl=Get-Acl -LiteralPath $privatePath
  $acl.SetAccessRuleProtection($true,$false)
  foreach($rule in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($rule)}
  foreach($principal in @('DESKTOP-P75562N\boris','NT AUTHORITY\SYSTEM','BUILTIN\Administrators')) {
   $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($principal,'FullControl','Allow')))
  }
  Set-Acl -LiteralPath $privatePath -AclObject $acl
 }
 # Stop only the temporary gateway bootstrap, never the subtitle importer.
 $bootstrap=Get-CimInstance Win32_Process | Where-Object {$_.Name -eq 'node.exe' -and $_.CommandLine -match 'deploy[/\\]gateway[/\\]home-supervisor.js'}
 foreach($process in $bootstrap){
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($process.ProcessId)" | ForEach-Object {Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue}
  Stop-Process -Id $process.ProcessId -ErrorAction Stop
 }
 $action=New-ScheduledTaskAction -Execute $node -Argument ('"'+(Join-Path $appFolder 'deploy/gateway/home-supervisor.js')+'"') -WorkingDirectory $appFolder
 $settings=New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
 $principal=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
 Register-ScheduledTask -TaskName 'Frame Private Gateway' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $principal -Force | Out-Null
 Start-ScheduledTask -TaskName 'Frame Private Gateway'
 # Guard the existing production Frame restart against unrelated processes/jobs.
 $listener=Get-NetTCPConnection -LocalPort 4318 -State Listen
 $old=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
 if($old.ProcessId -ne 64264 -or $old.Name -ne 'node.exe' -or $old.CommandLine -notmatch '(?:\s|"|^)server\.js(?:\s|"|$)'){throw 'Frame process changed; gateway installed but app was not restarted.'}
 $downloads=Invoke-RestMethod 'http://127.0.0.1:4318/api/downloads' -TimeoutSec 30
 if($downloads.local -ne $true){throw 'Frame owner check failed; app was not restarted.'}
 if(@($downloads.jobs | Where-Object {$_.stage -in @('moving','registering','indexing','cleanup')}).Count){throw 'Download import active; app was not restarted.'}
 Stop-Process -Id $old.ProcessId
 Wait-Process -Id $old.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
 $env:PUBLIC_ORIGIN='https://movies.painterreference.com'
 $frame=Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $appFolder 'output/server-gateway.log') -RedirectStandardError (Join-Path $appFolder 'output/server-gateway-error.log') -PassThru
 Write-Output ('Gateway task installed; Frame PID '+$frame.Id)
}finally{Stop-Transcript}
