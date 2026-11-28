// Reproduce the failed prototype inputs against real, locally cached evidence.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
import {embed} from '../isearch/model.js';
import {dialogueCorpus} from '../isearch/evidence.js';
import {retainBaselineCandidates} from '../isearch/candidates.js';
import {evidenceFor} from '../experiments/search-ai/evidence.js';
const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true}),cache=new DatabaseSync('data/isearch.sqlite.candidates.sqlite',{readOnly:true});
const root='data/ai-search-trial/',report={checkedAt:new Date().toISOString(),dialogue:[]};
try{
 for(const [name,id] of [['his-girl-friday-dialogue',18259],['living-dead-dialogue',2063]]){
  const prepared=JSON.parse(await readFile(root+name+'.json','utf8'));
  const [vector]=await embed([prepared.query]),corpus=dialogueCorpus(cache,prepared.query);
  const evidence=evidenceFor(catalogue,index,id,vector,{query:prepared.query,corpus});
  assert.ok(evidence.subtitles[0]?.dialogueReason,'Correct dialogue was not prioritized');
  if(id===18259)assert.match(evidence.subtitles[0].text,/Archie Leach/i);
  report.dialogue.push({title:evidence.title,firstClipReason:evidence.subtitles[0].dialogueReason,startMs:evidence.subtitles[0].startMs,endMs:evidence.subtitles[0].endMs});
 }
 const prepared=JSON.parse(await readFile(root+'godfather-story.json','utf8')),expanded=JSON.parse(await readFile(root+'godfather-story.expanded.json','utf8'));
 const identity=catalogue.prepare("SELECT external_id FROM movie_external_ids WHERE source='tmdb' AND movie_id=?"),key=id=>identity.get(id)?.external_id||'listing:'+id;
 const pool=[...prepared.candidates.map((row,i)=>({id:row.id,weight:1/(61+i)})),...expanded.candidates.map((row,i)=>({id:row.id,weight:10/(i+1)}))];
 const retained=retainBaselineCandidates(pool,prepared.candidates.map(row=>row.id),key);
 const protectedKeys=new Set(retained.map(row=>key(row.id)));
 assert.ok(prepared.candidates.every(row=>protectedKeys.has(key(row.id))));
 assert.ok(protectedKeys.has(key(25987)));
 report.candidates={original:prepared.candidates.length,retained:retained.length,allOriginalWorksRetained:true,godfatherRetained:true};
 await writeFile('data/search-input-regressions.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{cache.close();index.close();catalogue.close();}
