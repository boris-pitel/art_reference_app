// Read-only searches through the live local server; no GPU or provider calls.
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
const cases=JSON.parse(await readFile('experiments/search-ai/cases.json','utf8'));
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),results=[];
try{
 for(const item of cases){
  const external=db.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=? AND source='tmdb'").get(item.movieId)?.external_id;
  const ids=new Set(external?db.prepare("SELECT movie_id FROM movie_external_ids WHERE source='tmdb' AND external_id=?").all(external).map(row=>row.movie_id):[item.movieId]);
  const previous=JSON.parse(await readFile('data/ai-search-trial/'+item.id+'.json','utf8'));
  let reply,data;const start=performance.now();
  for(let attempt=0;attempt<2;attempt++){
   reply=await fetch('http://127.0.0.1:4318/api/isearch?'+new URLSearchParams({q:item.query}),{signal:AbortSignal.timeout(90000)});data=await reply.json();
   if(reply.ok)break;if(attempt||reply.status!==503)throw new Error(data.error||'Local search failed');
  }
  const position=data.results.findIndex(row=>ids.has(row.id));
  const row={id:item.id,title:item.title,before:previous.baselineRank,after:position<0?null:position+1,ms:Math.round(performance.now()-start),phrases:data.retrieval?.matchingPhrases,phraseQueryMs:data.retrieval?.timings?.textMs,top:data.results.slice(0,3).map(({id,score,reasons})=>({id,score,reasons}))};
  results.push(row);await writeFile('data/local-search-after-input-fixes.json',JSON.stringify(results,null,2));
  console.log(JSON.stringify({...row,top:undefined}));
 }
}finally{db.close();}
