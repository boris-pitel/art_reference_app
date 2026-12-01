const fs=require('node:fs'),crypto=require('node:crypto'),{spawnSync,execFileSync}=require('node:child_process');
const files=['isearch/query-spelling.js','isearch/core.js','isearch/worker.js','public/app.js','test/query-spelling.test.js','test/isearch-ui.test.js'];
const normalize=s=>s.replace(/\r\n/g,'\n'),hash=s=>crypto.createHash('sha256').update(normalize(s)).digest('hex');
const payload=files.map(path=>{let old;try{old=path==='test/isearch-ui.test.js'&&process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):execFileSync('git',['show','HEAD:movie_db/'+path],{encoding:'utf8',stdio:['ignore','pipe','ignore']});}catch{}const content=normalize(fs.readFileSync(path,'utf8'));return {path,content,oldHash:old===undefined?null:hash(old),newHash:hash(content)};});
const script=`set -eu
cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const payload=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(payload)).toString('base64')}','base64').toString());
const hash=s=>createHash('sha256').update(s.replace(/\\r\\n/g,'\\n')).digest('hex'),prior=new Map();
for(const file of payload){let content;try{content=readFileSync(file.path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}const actual=content===undefined?null:hash(content);if(actual!==file.oldHash&&actual!==file.newHash)throw Error('Live source differs; refusing overwrite: '+file.path);prior.set(file.path,content);}
const backup='../query-spelling-before-'+Date.now();mkdirSync(backup);
try{
 for(const file of payload){if(prior.get(file.path)!==undefined){mkdirSync(dirname(backup+'/'+file.path),{recursive:true});copyFileSync(file.path,backup+'/'+file.path);}mkdirSync(dirname(file.path),{recursive:true});writeFileSync(file.path,file.content);if(file.path.endsWith('.js'))execFileSync(process.execPath,['--check',file.path],{stdio:'pipe'});}
 console.log(execFileSync(process.execPath,['--test','test/query-spelling.test.js','test/isearch-ui.test.js','test/isearch.test.js','test/dialogue.test.js'],{encoding:'utf8'}));
}catch(e){for(const [path,content]of prior)if(content===undefined){try{unlinkSync(path);}catch{}}else writeFileSync(path,content);throw e;}
console.log('Query spelling code published; backup '+backup);
JS
launchctl kickstart -k gui/$(id -u)/org.frame.migration.catalogue
sleep 2
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {writeFileSync} from 'node:fs';
const cases=['russsian movei about honest tief','russian movie about honest thief','polish movie about Warsaw uprising. Fighters are hiding in the sewage system','a group of expats in nazi occupied Morocco','"of all the gin joints in all the towns in all the world she walks into mine"'];
const reports=[],d=new DatabaseSync('data/movies.sqlite',{readOnly:true});d.exec('PRAGMA busy_timeout=30000');
for(const q of cases){let response;const t=performance.now();for(let i=0;i<10;i++){try{const r=await fetch('http://127.0.0.1:4318/api/isearch?'+new URLSearchParams({q}),{signal:AbortSignal.timeout(90000)});assert.equal(r.status,200);response=await r.json();break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,1000));}}
reports.push({query:q,ms:Math.round(performance.now()-t),interpretation:response.interpretation,results:response.results.slice(0,5).map(x=>({...d.prepare('SELECT id,title,year,country FROM movies WHERE id=?').get(x.id),score:x.score}))});}
assert.equal(reports[0].interpretation.searchQuery,cases[1]);assert.deepEqual(reports[0].results.map(x=>x.id),reports[1].results.map(x=>x.id));assert.ok(reports[0].interpretation.countries.includes('Russia'));assert.equal(reports.at(-1).interpretation.dialogue,true);assert.ok(!reports.at(-1).interpretation.corrections);d.close();writeFileSync('data/query-spelling-live-checks.json',JSON.stringify(reports,null,2));console.log(JSON.stringify(reports));
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
