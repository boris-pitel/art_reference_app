const fs=require('node:fs'),crypto=require('node:crypto'),{spawnSync,execFileSync}=require('node:child_process');
const files=['core/browse.js','core/search-log.js','isearch/core.js','public/catalogue.js','public/app.js','public/index.html','public/admin.js','test/spoken-language.test.js'];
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
const backup='../spoken-language-before-'+Date.now();mkdirSync(backup);
try{
 for(const file of payload){if(prior.get(file.path)!==undefined){mkdirSync(dirname(backup+'/'+file.path),{recursive:true});copyFileSync(file.path,backup+'/'+file.path);}mkdirSync(dirname(file.path),{recursive:true});writeFileSync(file.path,file.content);if(file.path.endsWith('.js'))execFileSync(process.execPath,['--check',file.path],{stdio:'pipe'});}
 console.log(execFileSync(process.execPath,['--test','test/spoken-language.test.js','test/browse.test.js','test/search-log.test.js'],{encoding:'utf8'}));
}catch(e){for(const [path,content]of prior)if(content===undefined){try{unlinkSync(path);}catch{}}else writeFileSync(path,content);throw e;}
console.log('Spoken-language code published; backup '+backup);
JS
launchctl kickstart -k gui/$(id -u)/org.frame.migration.catalogue
sleep 2
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {DatabaseSync} from 'node:sqlite';
import {movieSpokenLanguages,matchesCountry} from './public/catalogue.js';
const get=async path=>{const r=await fetch('http://127.0.0.1:4318'+path,{signal:AbortSignal.timeout(90000)});assert.equal(r.status,200,'HTTP '+r.status+' '+path);return r.json();};
let meta;for(let i=0;i<10;i++){try{meta=await get('/api/browse/meta');break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,1000));}}
assert.ok(meta.languages.includes('Russian')&&meta.languages.includes('English'));
const russian=await get('/api/browse?language=Russian'),english=await get('/api/browse?language=English'),unknown=await get('/api/browse?language=unknown'),combined=await get('/api/browse?language=Russian&country=France');
assert.ok(russian.total>0&&english.total>0);assert.ok(russian.movies.every(m=>movieSpokenLanguages(m).includes('Russian')));assert.ok(english.movies.every(m=>movieSpokenLanguages(m).includes('English')));assert.ok(unknown.movies.every(m=>!movieSpokenLanguages(m).length));assert.ok(combined.movies.every(m=>matchesCountry(m,'France')&&movieSpokenLanguages(m).includes('Russian')));
const d=new DatabaseSync('data/movies.sqlite',{readOnly:true}),film=d.prepare("SELECT m.id,m.title FROM movies m JOIN movie_external_ids e ON e.movie_id=m.id WHERE e.source='tmdb' AND e.external_id='movie:62782' LIMIT 1").get();d.close();
const smart=await get('/api/isearch?'+new URLSearchParams({q:'A love affair between a businessman in Moscow and a woman in Saint Petersburg',provider:'tubi',search:film.title,language:'Russian'}));assert.ok(smart.results.some(r=>r.id===film.id));
const history=await get('/api/admin/searches?kind=isearch');assert.equal(history.searches[0].filters.language,'Russian');
const html=await fetch('http://127.0.0.1:4318/').then(r=>r.text());assert.ok(html.includes('id="language"'));
const publicStatus=(await fetch('https://movies.painterreference.com/api/browse?language=Russian',{signal:AbortSignal.timeout(15000)})).status;assert.equal(publicStatus,401);
const report={at:new Date().toISOString(),languages:meta.languages.length,russian:russian.total,english:english.total,unlisted:unknown.total,russianAndFrance:combined.total,iSearchVerified:true,searchHistoryVerified:true,unsignedPublicStatus:publicStatus};writeFileSync('data/spoken-language-live-checks.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
