const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const ports=execFileSync('C:/Windows/System32/netstat.exe',['-ano','-p','tcp'],{encoding:'utf8',windowsHide:true});
if(!ports.split(/\r?\n/).some(line=>/^\s*TCP\s+127\.0\.0\.1:4319\s+\S+\s+LISTENING\s+79520\s*$/.test(line)))throw Error('Playback process changed; nothing stopped.');
process.kill(79520);fs.writeFileSync('output/dvd-diagnostic-restart.json',JSON.stringify({restarted:true,at:new Date().toISOString()}));
