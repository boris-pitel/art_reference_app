import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOpenSubtitlesClient,selectSubtitle} from './opensubtitles-client.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const count=Number(process.argv[2]||200);
if(!Number.isSafeInteger(count)||count<1||count>1000)throw new Error('Sample size must be 1–1000');
const seed='frame-opensubtitles-coverage-2026-11-06-v1';
const credentials=JSON.parse(await readFile(resolve(root,'data/subtitles/opensubtitles.credentials.json'),'utf8'));
const client=createOpenSubtitlesClient(credentials),db=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
const totals={types:db.prepare('SELECT content_type,count(*) n FROM movies GROUP BY content_type').all()};
const rows=db.prepare(`SELECT m.id,m.title,m.year,m.country,x.external_id AS tmdbId FROM movies m JOIN movie_external_ids x
  ON x.movie_id=m.id AND x.source='tmdb' WHERE m.content_type='film' AND x.external_id LIKE 'movie:%' ORDER BY m.id`).all();
totals.verifiedFilmEntries=rows.length;
const unique=new Map();for(const row of rows)if(!unique.has(row.tmdbId))unique.set(row.tmdbId,row);
totals.uniqueVerifiedFilms=unique.size;db.close();
const sample=[...unique.values()].map(film=>({...film,draw:createHash('sha256').update(seed+film.tmdbId).digest('hex')})).sort((a,b)=>a.draw.localeCompare(b.draw)).slice(0,count);
const path=resolve(root,`data/subtitles/opensubtitles/coverage-${count}.json`);
let cached;try{cached=JSON.parse(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
const previous=cached?.seed===seed?new Map(cached.results.map(row=>[row.tmdbId,row])):new Map();
const report={seed,startedAt:new Date().toISOString(),totals,sampleSize:sample.length,results:[]};
async function save(){await writeFile(path,JSON.stringify(report,null,2));}
for(const film of sample){
  if(previous.has(film.tmdbId)&&!previous.get(film.tmdbId).error){report.results.push(previous.get(film.tmdbId));continue;}
  let result;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await client.search(film),id=Number(film.tmdbId.split(':')[1]);
      const matching=(response.data||[]).filter(row=>row.attributes?.feature_details?.feature_type==='Movie'&&Number(row.attributes.feature_details.tmdb_id)===id&&row.attributes.language==='en');
      result={id:film.id,title:film.title,year:film.year,country:film.country,tmdbId:film.tmdbId,
        englishAvailable:matching.length>0,strictlyImportable:!!selectSubtitle(matching,film),listings:response.total_count,pages:response.total_pages};break;
    }catch(error){
      if(attempt===2){result={tmdbId:film.tmdbId,title:film.title,error:error.message};break;}
      await new Promise(resolve=>setTimeout(resolve,error.status===429?10000:2000));
    }
  }
  report.results.push(result);await save();
  if(report.results.length%20===0)console.log(JSON.stringify({checked:report.results.length,available:report.results.filter(row=>row.englishAvailable).length,errors:report.results.filter(row=>row.error).length}));
}
const checked=report.results.filter(row=>!row.error),available=checked.filter(row=>row.englishAvailable).length,strict=checked.filter(row=>row.strictlyImportable).length;
const n=checked.length,p=available/n,z=1.96,d=1+z*z/n,center=(p+z*z/(2*n))/d,margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
report.finishedAt=new Date().toISOString();report.summary={checked:n,errors:report.results.length-n,englishAvailable:available,strictlyImportable:strict,percent:100*p,interval95:[100*(center-margin),100*(center+margin)]};
await save();console.log(JSON.stringify(report.summary));
