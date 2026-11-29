const fs=require('node:fs'),crypto=require('node:crypto'),{spawnSync,execFileSync}=require('node:child_process');
const files=['core/browse.js','core/title-groups.js','test/detail-group-cache.test.js'];
const normalize=s=>s.replace(/\r\n/g,'\n'),hash=s=>crypto.createHash('sha256').update(normalize(s)).digest('hex');
const payload=files.map(path=>{let old;try{old=execFileSync('git',['show','HEAD:movie_db/'+path],{encoding:'utf8',stdio:['ignore','pipe','ignore']});}catch{}const content=normalize(fs.readFileSync(path,'utf8'));return {path,content,oldHash:old===undefined?null:hash(old),newHash:hash(content)};});
const script=`set -eu
cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const payload=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(payload)).toString('base64')}','base64').toString());
const hash=s=>createHash('sha256').update(s.replace(/\\r\\n/g,'\\n')).digest('hex'),prior=new Map();
for(const file of payload){let content;try{content=readFileSync(file.path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}const actual=content===undefined?null:hash(content);if(actual!==file.oldHash&&actual!==file.newHash)throw Error('Live source differs; refusing overwrite: '+file.path);prior.set(file.path,content);}
const backup='../detail-cache-before-'+Date.now();mkdirSync(backup);
try{
 for(const file of payload){if(prior.get(file.path)!==undefined){mkdirSync(dirname(backup+'/'+file.path),{recursive:true});copyFileSync(file.path,backup+'/'+file.path);}mkdirSync(dirname(file.path),{recursive:true});writeFileSync(file.path,file.content);if(file.path.endsWith('.js'))execFileSync(process.execPath,['--check',file.path],{stdio:'pipe'});}
 console.log(execFileSync(process.execPath,['--test','test/detail-group-cache.test.js','test/browse.test.js','test/ratings.test.js'],{encoding:'utf8'}));
}catch(e){for(const [path,content]of prior)if(content===undefined){try{unlinkSync(path);}catch{}}else writeFileSync(path,content);throw e;}
console.log('Detail cache code published; backup '+backup);
JS
launchctl kickstart -k gui/$(id -u)/org.frame.migration.catalogue
sleep 2
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {createBrowserCatalogue} from './core/browse.js';
const d=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const b=createBrowserCatalogue(d);
let t=performance.now();const first=b.groups();const cold=Math.round(performance.now()-t);
t=performance.now();b.groups();const warm=Math.round(performance.now()-t);
console.log(JSON.stringify({coldIdentityMs:cold,warmIdentityMs:warm,members:first.members(2678)}));d.close();
for(const id of [2678,9994,151202,2678]){const t=performance.now();const r=await fetch('http://127.0.0.1:4318/api/movies/'+id);if(r.status!==200)throw Error('HTTP '+r.status);const m=await r.json();console.log(JSON.stringify({id,title:m.title,ms:Math.round(performance.now()-t)}));}
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
