const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const rows=JSON.parse(fs.readFileSync('output/russian-film-hub/identities.json'));
const script=`cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {DatabaseSync} from 'node:sqlite';import {searchText} from './public/catalogue.js';
const rows=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(rows)).toString('base64')}','base64'));
const d=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const key=s=>searchText(s||'').normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^\\p{L}\\p{N}]/gu,'').replace(/^the/,'');
const movies=d.prepare('SELECT id,title,year,director,country FROM movies').all().map(m=>({...m,key:key(m.title)}));
const ext=d.prepare("SELECT movie_id,external_id FROM movie_external_ids WHERE source='tmdb'").all();
const results=rows.map(r=>{
 const names=new Set([r.title,r.originalTitle,r.tmdbTitle].filter(Boolean).map(key));
 const idMatches=new Set(ext.filter(e=>e.external_id==='movie:'+r.tmdbId).map(e=>e.movie_id));
 const titleMatches=movies.filter(m=>names.has(m.key)&&Math.abs(m.year-r.year)<=1);
 const identityMatches=movies.filter(m=>idMatches.has(m.id));
 const possibleDirectorMatches=movies.filter(m=>Math.abs(m.year-r.year)<=1&&r.directors.some(dir=>key(dir).length>5&&key(m.director).includes(key(dir))));
 return {...r,fullCatalogueMatches:identityMatches.length?identityMatches:titleMatches,possibleDirectorMatches,state:identityMatches.length?'existing-verified-identity':titleMatches.length?'existing-title-year':possibleDirectorMatches.length?'translated-title-review':r.identityState==='missing-verified-identity'?'not-found-after-full-check':'needs-review'};
});console.log(JSON.stringify(results));d.close();
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});if(r.status!==0){process.stderr.write(r.stderr);process.exit(1);}fs.writeFileSync('output/russian-film-hub/verified-candidates.json',r.stdout);
const result=JSON.parse(r.stdout);console.log(JSON.stringify({counts:result.reduce((a,x)=>(a[x.state]=(a[x.state]||0)+1,a),{}),newCandidates:result.filter(x=>x.state==='not-found-after-full-check').map(x=>({title:x.title,original:x.originalTitle,year:x.year,tmdb:x.tmdbId}))}));
