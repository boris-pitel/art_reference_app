import {frozenSearch} from './local-search.js';
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {embed} from '../../isearch/model.js';
import {evidenceFor,hash,rankOf} from './evidence.js';
import {dialogueCorpus} from '../../isearch/evidence.js';

const root=resolve(process.env.FRAME_TRIAL_DIR||'data/ai-search-trial-v4-frozen');await mkdir(root,{recursive:true});
const cases=JSON.parse(await readFile(new URL('./cases-v4.json',import.meta.url),'utf8'));
const catalogue=new DatabaseSync(resolve(root,'movies.sqlite'),{readOnly:true}),index=new DatabaseSync(resolve(root,'isearch.sqlite'),{readOnly:true});
const cache=new DatabaseSync(resolve(root,'isearch.sqlite.candidates.sqlite'),{readOnly:true});
const local=frozenSearch(root);
const generation=()=>Object.fromEntries(index.prepare("SELECT key,value FROM metadata WHERE key IN ('model','builtAt','subtitlesBuiltAt') ORDER BY key").all().map(row=>[row.key,row.value]));
const snapshot=generation();
const manifest={startedAt:new Date().toISOString(),snapshot,cases:cases.length,note:'Frozen current catalogue. Casablanca and Sebastian Cole were manually enriched before this trial and are flagged separately. Both methods use the same evidence; no production edits are made.'};
const manifestPath=resolve(root,'manifest.json');
try{
 let previous;try{previous=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 if(previous&&hash(previous.snapshot)!==hash(snapshot))throw new Error('Index changed since this trial was started; use a fresh trial folder instead of mixing snapshots.');
 if(!previous)await writeFile(manifestPath,JSON.stringify(manifest,null,2));
 for(const item of cases){
  const path=resolve(root,item.id+'.json');
  try{const cached=JSON.parse(await readFile(path,'utf8'));if(cached.query===item.query&&hash(cached.snapshot)===hash(snapshot)){console.log(JSON.stringify({case:item.id,cached:true}));continue;}throw new Error('Existing case differs');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(hash(generation())!==hash(snapshot))throw new Error('Index changed during preparation; stopping to preserve comparable evidence.');
  const movie=catalogue.prepare('SELECT title,director,year FROM movies WHERE id=?').get(item.movieId);
  if(movie?.title!==item.title||movie.director!==item.director)throw new Error('Expected film identity changed: '+item.id);
  const identities=catalogue.prepare("SELECT external_id FROM movie_external_ids WHERE source='tmdb' AND movie_id=?").all(item.movieId).map(row=>row.external_id);
  const expectedIds=identities.length?catalogue.prepare("SELECT DISTINCT movie_id FROM movie_external_ids WHERE source='tmdb' AND external_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(identities)).map(row=>row.movie_id):[item.movieId];
  for(const id of item.equivalentMovieIds||[]){
   const alias=catalogue.prepare('SELECT title,year FROM movies WHERE id=?').get(id);
   if(alias?.title!==movie.title||alias.year!==movie.year)throw new Error('Reviewed equivalent listing changed');
   if(!expectedIds.includes(id))expectedIds.push(id);
  }
  const started=performance.now();
  const response=await local.search(item.query),baselineMs=Math.round(performance.now()-started);
  const [vector]=await embed([item.query]);
  const corpus=dialogueCorpus(cache,item.query);
  const candidates=response.results.slice(0,80).map(row=>({...evidenceFor(catalogue,index,row.id,vector,{query:item.query,corpus}),baselineScore:row.score}));
  if(hash(generation())!==hash(snapshot))throw new Error('Index changed during preparation; current case was not saved.');
  const report={...item,expectedIds,snapshot,baselineMs,baselineRank:rankOf(response.results,expectedIds),baselineResults:response.results.map(({id,score})=>({id,score})),candidates};
  await writeFile(path+'.tmp',JSON.stringify(report,null,2));await rename(path+'.tmp',path);
  console.log(JSON.stringify({case:item.id,baselineRank:report.baselineRank,inCandidatePool:candidates.some(row=>expectedIds.includes(row.id)),candidates:candidates.length}));
 }
}finally{local.close();cache.close();catalogue.close();index.close();}
