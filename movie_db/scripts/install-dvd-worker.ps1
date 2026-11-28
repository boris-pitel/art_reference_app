$ErrorActionPreference='Stop'
$frameRoot='C:\Development\art_reference_app\movie_db'
$frameNode='C:\Program Files\nodejs\node.exe'
$frameUser="$env:USERDOMAIN\$env:USERNAME"
$frameAction=New-ScheduledTaskAction -Execute $frameNode -Argument "$frameRoot\playback\dvd-worker.js" -WorkingDirectory $frameRoot
$framePrincipal=New-ScheduledTaskPrincipal -UserId $frameUser -LogonType Interactive -RunLevel Limited
$frameSettings=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Frame DVD Preparation' -Action $frameAction -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $frameUser) -Principal $framePrincipal -Settings $frameSettings -Force | Out-Null
Start-ScheduledTask -TaskName 'Frame DVD Preparation'
& $frameNode "$frameRoot\scripts\restart-dvd-worker-service.cjs"
