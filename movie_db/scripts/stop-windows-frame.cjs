const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);const expectedPid=11032,report=value=>fs.writeFileSync('data/mac-migration/windows-server-stop.json',JSON.stringify({...value,at:new Date().toISOString()},null,2));
(async()=>{try{
 const ports=execFileSync('C:/Windows/System32/netstat.exe',['-ano','-p','tcp'],{encoding:'utf8',windowsHide:true});
 if(!ports.split(/\r?\n/).some(line=>new RegExp('^\\s*TCP\\s+127\\.0\\.0\\.1:4318\\s+\\S+\\s+LISTENING\\s+'+expectedPid+'\\s*$').test(line)))throw Error('Windows Frame listener changed; nothing stopped.');
 const live=await fetch('https://movies.painterreference.com/api/auth/config',{signal:AbortSignal.timeout(15000)});if(!live.ok)throw Error('Public Mac website is not healthy; nothing stopped.');
 const r=await fetch('http://127.0.0.1:4318/api/downloads',{signal:AbortSignal.timeout(10000)}),s=await r.json();if(!r.ok||s.local!==true||typeof s.configured!=='boolean')throw Error('Windows Frame identity check failed.');
 if(s.jobs?.some(x=>['moving','registering','indexing','cleanup'].includes(x.stage)))throw Error('A movie import is currently active; nothing stopped.');
 process.kill(expectedPid);report({state:'stopped',pid:expectedPid});console.log('Windows Frame server stopped.');
}catch(e){report({state:e.code==='EPERM'?'administrator-required':'error',error:e.message});console.error(e.message);process.exitCode=1;}})();
