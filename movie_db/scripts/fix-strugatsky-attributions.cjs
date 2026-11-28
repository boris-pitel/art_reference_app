// Apply the two reviewed catalogue corrections; retain evidence and prior values.
const fs=require('node:fs');const crypto=require('node:crypto');const {spawnSync}=require('node:child_process');
const code=fs.readFileSync('core/literary-authors.js','utf8').replace(/\r\n/g,'\n');
const previous=code.replace(/^ CREATE TABLE IF NOT EXISTS literary_source_overrides.*\n/m,'').replace(/^ CREATE VIEW IF NOT EXISTS literary_all_source_credits.*\n/m,'').replaceAll('FROM literary_all_source_credits c','FROM literary_source_credits c').replaceAll('JOIN literary_all_source_credits c','JOIN literary_source_credits c');
const hash=crypto.createHash('sha256').update(previous).digest('hex');
const fix=`
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {openDatabase} from './core/database.js';
import {ensureLiteraryAuthors,literaryMovieIds,literarySources} from './core/literary-authors.js';
const d=openDatabase('data/movies.sqlite');d.exec('PRAGMA busy_timeout=15000');
const german=d.prepare('SELECT id,title,year,director FROM movies WHERE id=9994').get();
const saraksh=d.prepare('SELECT id,title,year,director FROM movies WHERE id=53291').get();
assert.equal(german.title,'É Difícil Ser um Deus');assert.equal(german.director,'Aleksei German');assert.equal(german.year,2013);
assert.equal(saraksh.title,'The Inhabited Island. Planet Saraksh');assert.equal(saraksh.director,'Fyodor Bondarchuk');
const authors=d.prepare("SELECT id,name FROM literary_authors WHERE name IN ('Arkadiy Strugatskiy','Boris Strugatskiy')").all();assert.equal(authors.length,2);
const ext=d.prepare("SELECT * FROM movie_external_ids WHERE movie_id=9994 AND source='tmdb'").get();assert.ok(!ext||ext.external_id==='movie:110402');
assert.equal(d.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=53291 AND source='tmdb'").get().external_id,'movie:1114631');
ensureLiteraryAuthors(d);
const audit={at:new Date().toISOString(),german,saraksh,previousExternalId:ext||null,previousOverrides:d.prepare("SELECT * FROM literary_source_overrides WHERE external_id='movie:1114631'").all(),authors};
writeFileSync('../strugatsky-before-'+Date.now()+'.json',JSON.stringify(audit,null,2));
d.exec('BEGIN IMMEDIATE');try{
 d.prepare("INSERT INTO movie_external_ids(movie_id,source,external_id,evidence_json,checked_at) VALUES(9994,'tmdb','movie:110402',?,?) ON CONFLICT(movie_id,source) DO NOTHING").run(JSON.stringify({method:'Reviewed provider title, director, runtime, plot and TMDb identity',sources:['https://www.filmin.pt/filme/e-dificil-ser-um-deus','https://www.themoviedb.org/movie/110402'],reviewedAt:audit.at}),audit.at);
 for(const a of authors)d.prepare('INSERT OR REPLACE INTO literary_source_overrides VALUES(?,?,?,?,?)').run(a.id,'movie:1114631','Novel','https://kino.mail.ru/cinema/movies/946392_obitaemii_ostrov_planeta_saraksh/',Date.now());
 const ids=literaryMovieIds(d,'Strugatsky');assert.ok(ids.has(9994)&&ids.has(53291));
 for(const id of [9994,53291])assert.equal(literarySources(d,[id]).length,2);
 d.exec('COMMIT');
}catch(e){d.exec('ROLLBACK');throw e;}
console.log(JSON.stringify({corrected:[german,saraksh],sources:[9994,53291].map(id=>({id,authors:literarySources(d,[id])}))}));d.close();
`;
const script=`set -eu
cd /Users/dpitel/FrameTrial-20261124/app
actual=$(shasum -a 256 core/literary-authors.js | cut -d ' ' -f 1)
test "$actual" = '${hash}' || { echo 'Live code changed; refusing overwrite.'; exit 1; }
backup=../literary-attribution-before-$(date -u +%Y%m%dT%H%M%SZ).js
cp core/literary-authors.js "$backup"
printf '%s' '${Buffer.from(code).toString('base64')}' | base64 -D > core/literary-authors.js
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
${fix}
JS
launchctl kickstart -k gui/$(id -u)/org.frame.migration.catalogue
sleep 2
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4318';
let result;
for(let i=0;i<10;i++){try{const r=await fetch(base+'/api/browse?author=Strugatsky');if(!r.ok)throw Error('HTTP '+r.status);result=await r.json();break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,1000));}}
const ids=new Set(result.movies.map(m=>m.id));assert.ok(ids.has(9994)&&ids.has(53291));assert.ok(result.total>=6);
for(const id of [9994,53291]){const detail=await fetch(base+'/api/movies/'+id).then(r=>r.json());assert.equal(detail.literarySources.filter(a=>/Strugat/.test(a.name)).length,2);}
console.log(JSON.stringify({verifiedTotal:result.total,titles:result.movies.map(m=>({id:m.id,title:m.title}))}));
const publicStatus=(await fetch('https://movies.painterreference.com/api/browse?author=Strugatsky')).status;assert.equal(publicStatus,401);console.log('Public authentication protection: '+publicStatus);
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});
process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
