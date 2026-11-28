$ErrorActionPreference='Stop'
$appFolder=Split-Path -Parent $PSScriptRoot
Stop-ScheduledTask -TaskName 'Frame Private Gateway'
$systemKey=Join-Path $appFolder 'data/gateway/system-tunnel-v2'
Copy-Item -LiteralPath (Join-Path $appFolder 'data/gateway/tunnel-v2') -Destination $systemKey -Force
$acl=Get-Acl -LiteralPath $systemKey
$acl.SetAccessRuleProtection($true,$false)
foreach($rule in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($rule)}
$systemPrincipal=New-Object System.Security.Principal.NTAccount('NT AUTHORITY','SYSTEM')
$acl.SetOwner($systemPrincipal)
foreach($principal in @('NT AUTHORITY\SYSTEM','BUILTIN\Administrators')){$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($principal,'FullControl','Allow')))}
Set-Acl -LiteralPath $systemKey -AclObject $acl
$connectionPath=Join-Path $appFolder 'data/gateway/connection.json'
$connection=Get-Content -LiteralPath $connectionPath -Raw | ConvertFrom-Json
$connection | Add-Member -NotePropertyName keyFile -NotePropertyValue 'system-tunnel-v2' -Force
$connection | ConvertTo-Json | Set-Content -LiteralPath $connectionPath -Encoding ASCII
# Task Scheduler terminates the process tree; wait for its listeners to close.
for($attempt=0;$attempt -lt 20;$attempt++){
 if(!(Get-NetTCPConnection -LocalPort 4319 -State Listen -ErrorAction SilentlyContinue)){break}
 Start-Sleep -Milliseconds 250
}
Start-ScheduledTask -TaskName 'Frame Private Gateway'
Get-ScheduledTask -TaskName 'Frame Private Gateway' | Select-Object TaskName,State | Out-File (Join-Path $appFolder 'output/gateway-task-status.txt')
