const fs=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process'),{DatabaseSync,backup}=require('node:sqlite');
const root='/Users/dpitel/FrameTrial-20261124',stage='data/mac-migration',stamp=Date.now();
function run(cmd,args,input){return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('exit',code=>code===0?resolve(out):reject(Error(cmd+' failed: '+err.slice(-1000))));p.stdin.end(input);});}
const mac=s=>run('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],s);
const gate=s=>run('ssh',['-i','data/gateway/lightsail.pem','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=data/gateway/known_hosts','ubuntu@52.3.81.186','sh','-s'],s);
const upload=(a,b)=>run('scp',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes',a,'dpitel@192.168.1.62:'+b]);
const install=(contents,dest)=>`printf '%s' '${Buffer.from(contents).toString('base64')}' | base64 -d | sudo -n tee '${dest}' >/dev/null\n`;
(async()=>{
 let maintenance=false,switched=false;
 const old=await fs.readFile(stage+'/frame-public.before.conf','utf8'),oldMedia=await fs.readFile(stage+'/frame-media.before.conf','utf8');
 try{
  const d=new DatabaseSync('data/isearch.sqlite',{readOnly:true});const expected=d.prepare('SELECT key,value FROM metadata ORDER BY key').all();d.close();
  const actual=await mac(`set -eu\ncd '${root}/app'\n../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'\nimport {DatabaseSync} from 'node:sqlite';const d=new DatabaseSync('data/isearch.sqlite',{readOnly:true});console.log(JSON.stringify(d.prepare('SELECT key,value FROM metadata ORDER BY key').all()));d.close();\nJS\n`);
  if(JSON.stringify(expected)!==JSON.stringify(JSON.parse(actual.trim())))throw Error('Search generations differ; final sync stopped');
  await run(process.execPath,['scripts/check-playback-idle.cjs']);
  const paused=old.replace('        proxy_pass http://127.0.0.1:14318;','        add_header Retry-After 90 always;\n        return 503 "Frame is moving to its new computer. Please refresh shortly.";');
  await gate('set -eu\nsudo -n cp /etc/nginx/sites-enabled/frame-public /etc/frame-gateway/frame-public.pre-mac-'+stamp+'\n'+install(paused,'/etc/nginx/sites-enabled/frame-public')+'sudo -n nginx -t\nsudo -n systemctl reload nginx\n');maintenance=true;console.log('Brief catalogue maintenance started.');
  for(const name of ['movies.sqlite','playback-grants.sqlite']){const filename=stage+'/final-'+stamp+'-'+name;const db=new DatabaseSync('data/'+name,{readOnly:true});try{await backup(db,filename);}finally{db.close();}await upload(filename,root+'/app/data/'+name+'.final');}
  console.log('Latest catalogue and streaming permissions copied.');
  console.log(await mac(`set -eu
cd '${root}/app'
for name in catalogue playback; do launchctl bootout gui/$(id -u)/org.frame.migration.$name; done
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {DatabaseSync} from 'node:sqlite';import {rename,copyFile} from 'node:fs/promises';
for(const name of ['movies.sqlite','playback-grants.sqlite']){const p='data/'+name,d=new DatabaseSync(p);d.exec('PRAGMA wal_checkpoint(TRUNCATE)');d.close();await copyFile(p,'../migration-backup/'+name+'.${stamp}');await rename(p+'.final',p);const check=new DatabaseSync(p,{readOnly:true});if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Catalogue integrity failed');check.close();}
JS
for name in catalogue playback; do launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/org.frame.migration.$name.plist"; done
sleep 3
curl -fsS http://127.0.0.1:4318/api/auth/config
`));
  const next=await fs.readFile(stage+'/frame-public.mac.conf','utf8'),media=await fs.readFile(stage+'/frame-media.mac.conf','utf8');
  await gate('set -eu\n'+install(next,'/etc/nginx/sites-enabled/frame-public')+install(media,'/etc/frame-gateway/media.conf')+'sudo -n nginx -t\nsudo -n nginx -t -c /etc/frame-gateway/media.conf\nsudo -n systemctl reload nginx\nif systemctl is-active --quiet frame-media; then sudo -n nginx -c /etc/frame-gateway/media.conf -s reload; fi\ncurl -fsS --retry 10 --retry-all-errors --retry-delay 1 --max-time 10 --resolve movies.painterreference.com:443:127.0.0.1 https://movies.painterreference.com/api/auth/config\n');switched=true;maintenance=false;
  const state=JSON.parse(await fs.readFile(stage+'/status.json','utf8'));state.state='mac-live-final-checks';state.updatedAt=new Date().toISOString();state.publicRoute='Mac listeners 14328/14329; download controls remain Windows 14318';state.completed.push('Owner visual playback passed','Subtitle archive verified on Mac: 27642 indexed outcomes','Final catalogue and streaming permissions synchronized','Public HTTPS gateway switched to Mac; Windows downloads preserved');state.pending=['Enable Mac subtitle supervisor','Enable persistent completed-download publication','Final public authentication and playback checks'];await fs.writeFile(stage+'/status.json',JSON.stringify(state,null,2));
  await fs.writeFile(stage+'/download-publication-status.json',JSON.stringify({processed:{},errors:{},resetReason:'Final catalogue snapshot replaced candidate publication mappings',updatedAt:new Date().toISOString()},null,2));
  console.log('Public Frame now uses the Mac. Windows torrent worker unchanged.');
 }catch(error){
  if(maintenance||switched){try{await gate('set -eu\n'+install(old,'/etc/nginx/sites-enabled/frame-public')+install(oldMedia,'/etc/frame-gateway/media.conf')+'sudo -n nginx -t\nsudo -n systemctl reload nginx\nif systemctl is-active --quiet frame-media; then sudo -n nginx -c /etc/frame-gateway/media.conf -s reload; fi\n');console.error('Public route restored to Windows.');}catch{console.error('Gateway rollback needs immediate attention.');}}
  throw error;
 }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
