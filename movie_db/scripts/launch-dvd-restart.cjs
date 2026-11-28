const {execFileSync}=require('node:child_process');
const command="$p=New-Object System.Diagnostics.ProcessStartInfo;$p.FileName='C:\\Program Files\\nodejs\\node.exe';$p.Arguments='C:\\Development\\art_reference_app\\movie_db\\scripts\\restart-dvd-player.cjs';$p.UseShellExecute=$true;$p.Verb='runas';$p.WindowStyle='Hidden';[System.Diagnostics.Process]::Start($p).Id";
console.log(execFileSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:120000}));
