import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRetrieval} from '../isearch/retrieval.js';
import {createBrowserCatalogue} from '../core/browse.js';
import {embed} from '../isearch/model.js';
import {rank} from '../isearch/core.js';
const path=resolve('data/isearch.sqlite'),source=new DatabaseSync(path,{readOnly:true}),catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const retrieval=createRetrieval(path+'.candidates.sqlite'),browse=createBrowserCatalogue(catalogue,{actorCachePath:resolve('data/actor-search.json')});
try{
 const before=JSON.parse(await readFile('data/isearch-optimization-before.json','utf8')),report=[];
 const metadata=Object.fromEntries(source.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value]));retrieval.sync(source,metadata);
 const warmStart=performance.now();browse.browse(new URLSearchParams({limit:'1'}));
 const [warmVector]=await embed(['search warmup']);retrieval.select(source,'search warmup',warmVector,browse.eligible(new URLSearchParams()));
 const warmupMs=Math.round(performance.now()-warmStart);
 for(const old of before.slice(0,Number(process.argv[2]||before.length))){
  const start=performance.now(),cpu=process.cpuUsage(),movies=browse.eligible(new URLSearchParams(old.filters),new Set(catalogue.prepare("SELECT movie_id FROM user_watchlist WHERE user_id='borispitel1@gmail.com'").all().map(row=>row.movie_id)));
  const eligibleDone=performance.now(),[vector]=await embed([old.filters.q]),modelDone=performance.now(),candidates=retrieval.select(source,old.filters.q,vector,movies),selectionDone=performance.now(),result=rank(old.filters.q,vector,candidates.docs,candidates.movies,150,{interpretation:candidates.interpretation,dialogueCorpus:candidates.dialogueCorpus});
  const elapsed=Math.round(performance.now()-start),used=process.cpuUsage(cpu),top=old.results.slice(0,20).map(row=>row.id),found=new Set(result.results.slice(0,20).map(row=>row.id));
  const row={filters:old.filters,beforeMs:old.ms,afterMs:elapsed,cpuMs:(used.user+used.system)/1000,timings:{eligibleMs:Math.round(eligibleDone-start),modelMs:Math.round(modelDone-eligibleDone),rankMs:Math.round(performance.now()-selectionDone)},firstBefore:old.results[0]?.id,firstAfter:result.results[0]?.id,top20Overlap:top.length?top.filter(id=>found.has(id)).length/top.length:1,beforeMatched:old.matched,afterMatched:result.matched,retrieval:candidates.stats,results:result.results};report.push(row);
  console.log(JSON.stringify({...row,results:undefined}));
 }
 await writeFile(process.argv[3]||'data/isearch-optimization-offline.json',JSON.stringify({warmupMs,checks:report,memory:process.memoryUsage()},null,2));
}finally{retrieval.close();source.close();catalogue.close();}
