const path=require('node:path'),{spawnSync,spawn}=require('node:child_process');
const command='wscript.exe "'+path.resolve('scripts/start-download-publication.vbs')+'"';
const r=spawnSync('reg',['add','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','/v','Frame completed download publication','/t','REG_SZ','/d',command,'/f'],{encoding:'utf8',windowsHide:true});
if(r.status!==0){console.error('Unable to register publication startup.');process.exit(1);}
const p=spawn('wscript.exe',[path.resolve('scripts/start-download-publication.vbs')],{detached:true,windowsHide:true,stdio:'ignore'});p.unref();console.log('Completed-download publication enabled now and after Windows sign-in.');
