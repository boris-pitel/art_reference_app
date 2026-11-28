$ErrorActionPreference = 'Stop'
$appFolder = Split-Path -Parent $PSScriptRoot
$nodeExecutable = (Get-Command node -ErrorAction Stop).Source
$launcher = Join-Path $PSScriptRoot 'play-vlc.js'
$wrapper = Join-Path $PSScriptRoot 'play-vlc.vbs'
if (-not (Test-Path -LiteralPath $launcher)) { throw 'Frame VLC launcher is missing.' }
# Validate the whole URL before creating a command line; it can contain only a numeric file ID.
$nodeLiteral = $nodeExecutable.Replace('"','""')
$launcherLiteral = $launcher.Replace('"','""')
$script = @"
If WScript.Arguments.Count <> 1 Then WScript.Quit 1
If InStr(WScript.Arguments(0), vbLf) > 0 Or InStr(WScript.Arguments(0), vbCr) > 0 Then WScript.Quit 1
Set pattern = New RegExp
pattern.Pattern = "^frame-vlc://play/[1-9][0-9]{0,14}/?$"
pattern.IgnoreCase = True
If Not pattern.Test(WScript.Arguments(0)) Then WScript.Quit 1
Set shell = CreateObject("WScript.Shell")
shell.Run Chr(34) & "$nodeLiteral" & Chr(34) & " " & Chr(34) & "$launcherLiteral" & Chr(34) & " " & Chr(34) & WScript.Arguments(0) & Chr(34), 0, False
"@
Set-Content -LiteralPath $wrapper -Value $script -Encoding Unicode
$scheme = 'HKCU:\Software\Classes\frame-vlc'
New-Item -Path $scheme -Force | Out-Null
Set-Item -LiteralPath $scheme -Value 'URL:Frame VLC playback'
New-ItemProperty -LiteralPath $scheme -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
New-Item -Path "$scheme\shell\open\command" -Force | Out-Null
$hostExecutable = Join-Path $env:WINDIR 'System32\wscript.exe'
Set-Item -LiteralPath "$scheme\shell\open\command" -Value ('"' + $hostExecutable + '" "' + $wrapper + '" "%1"')
Write-Output 'Frame Play in VLC links are installed for this Windows user.'
