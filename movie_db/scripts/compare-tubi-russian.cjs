const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const source=JSON.parse(fs.readFileSync('output/russian-film-hub/tubi-russian-discovery.json'));
const script=`cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {DatabaseSync} from 'node:sqlite';import {searchText} from './public/catalogue.js';
const source=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(source)).toString('base64')}','base64'));
const d=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const key=s=>searchText(s||'').normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^\\p{L}\\p{N}]/gu,'').replace(/^the/,'');
const movies=d.prepare('SELECT id,title,year,director FROM movies').all().map(m=>({...m,key:key(m.title)}));
const ext=d.prepare("SELECT movie_id,external_id FROM movie_external_ids WHERE source='tmdb'").all(),byId=new Map(movies.map(m=>[m.id,m]));
const rows=source.rows.map(r=>{
 const ids=ext.filter(e=>e.external_id==='movie:'+r.tmdbId).map(e=>e.movie_id),names=new Set([r.title,r.originalTitle].map(key));
 const matches=ids.length?ids.map(id=>byId.get(id)):movies.filter(m=>names.has(m.key)&&Math.abs(m.year-r.year)<=1);
 return {...r,state:ids.length?'existing-verified-identity':matches.length?'title-match-needs-review':'potential-new-title',matches};
});console.log(JSON.stringify({...source,rows,counts:rows.reduce((a,r)=>(a[r.state]=(a[r.state]||0)+1,a),{})}));d.close();
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:10*1024*1024});if(r.status!==0){process.stderr.write(r.stderr);process.exit(1);}fs.writeFileSync('output/russian-film-hub/tubi-frame-comparison.json',r.stdout);const result=JSON.parse(r.stdout);console.log(JSON.stringify({total:result.total,checked:result.rows.length,unique:new Set(result.rows.map(r=>r.tmdbId)).size,counts:result.counts}));
