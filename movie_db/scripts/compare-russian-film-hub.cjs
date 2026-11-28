const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const films=JSON.parse(fs.readFileSync('output/russian-film-hub/catalogue.json'));
const script=`cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {searchText} from './public/catalogue.js';
const films=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(films)).toString('base64')}','base64'));
const d=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const key=s=>searchText(s).normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^\\p{L}\\p{N}]/gu,'').replace(/^the/,'');
const titles=new Set(films.map(f=>key(f.title)));
const movies=d.prepare('SELECT id,title,year,director,country FROM movies').all().filter(m=>titles.has(key(m.title))||/russia|soviet|ussr|росси|ссср/i.test(m.country||''));
const ids=new Set(movies.map(m=>m.id));
const external=d.prepare('SELECT movie_id,source,external_id FROM movie_external_ids').all().filter(e=>ids.has(e.movie_id));
console.log(JSON.stringify({movies,external}));
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:10*1024*1024});if(r.status!==0){process.stderr.write(r.stderr);process.exit(1);}fs.writeFileSync('output/russian-film-hub/frame-candidates.json',r.stdout);
console.log(JSON.stringify({catalogueSnapshotSaved:true,candidates:JSON.parse(r.stdout).movies.length}));
