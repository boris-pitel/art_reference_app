import {frozenSearch} from './local-search.js';
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {embed} from '../../isearch/model.js';
import {normalize} from '../../isearch/core.js';
import {dialogueCorpus} from '../../isearch/evidence.js';
import {retainBaselineCandidates} from '../../isearch/candidates.js';
import {modelName,hash,evidenceFor,expansionPrompt,expansionSchema,validateExpansion,phraseCandidates,rerankPrompt,scoreSchema,validateScores,shuffled,rankOf} from './evidence.js';

// Experiment only: no production code imports this module. Access the rented
// model through a private SSH forward, never a public Ollama API.
const endpoint=new URL(process.env.FRAME_TRIAL_OLLAMA_URL||'http://127.0.0.1:11435');
if(endpoint.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname)||endpoint.username||endpoint.password)throw new Error('Use a private local SSH-forwarded model endpoint');
const root=resolve(process.env.FRAME_TRIAL_DIR||'data/ai-search-trial-v4-frozen'),limit=Number(process.argv[2]||30);
if(!Number.isSafeInteger(limit)||limit<1||limit>30)throw new Error('Use 1–30 cases');
const cases=JSON.parse(await readFile(new URL('./cases-v4.json',import.meta.url),'utf8')).slice(0,limit);
const tags=await fetch(new URL('/api/tags',endpoint),{signal:AbortSignal.timeout(15000)}).then(reply=>{if(!reply.ok)throw new Error('Model service unavailable');return reply.json();});
const model=tags.models?.find(item=>item.name===modelName);if(!model?.digest)throw new Error('Selected model is not downloaded');
const catalogue=new DatabaseSync(resolve(root,'movies.sqlite'),{readOnly:true}),index=new DatabaseSync(resolve(root,'isearch.sqlite'),{readOnly:true});
const cache=new DatabaseSync(resolve(root,'isearch.sqlite.candidates.sqlite'),{readOnly:true});
const local=frozenSearch(root);
const snapshot=()=>Object.fromEntries(index.prepare("SELECT key,value FROM metadata WHERE key IN ('model','builtAt','subtitlesBuiltAt') ORDER BY key").all().map(row=>[row.key,row.value]));
const allTitles=catalogue.prepare("SELECT id,title FROM movies WHERE content_type='film'").all();
const workKey=id=>local.workKey(id);
const titleKey=title=>normalize(title).replace(/^the /,'');
const budget=JSON.parse(await readFile(resolve(root,'budget.json'),'utf8'));
const stopBefore=Date.parse(budget.stopBefore);
if(!Number.isFinite(stopBefore)||stopBefore<=Date.now()||!(budget.maxSpendUsd>0&&budget.maxSpendUsd<=2))throw new Error('Trial rental budget is missing, expired or exceeds approval');
const deadline=Math.min(Date.now()+95*60*1000,stopBefore),options={temperature:0,seed:42,num_ctx:8192,num_predict:900};
let calls=0,cacheHits=0;
const protocolHash=hash(await Promise.all(['./run.js','./prepare.js','./local-search.js','./evidence.js','./cases-v4.json','../../isearch/candidates.js','../../isearch/evidence.js','../../isearch/dialogue.js','../../isearch/core.js','../../isearch/retrieval.js'].map(async path=>[path,await readFile(new URL(path,import.meta.url),'utf8')])));
const report={protocol:'v4-preserve-candidates-and-dialogue',protocolHash,pilotCases:5,startedAt:new Date().toISOString(),model:modelName,digest:model.digest,mode:'Original candidates are retained; additional works have a separate budget. Verified dialogue evidence is prioritized in model input. Expected answers are never passed to the model.',cases:[]};
async function atomic(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);}
async function inference(messages,format,path){
 const requestHash=hash([model.digest,messages,options,format]);let cached;
 try{cached=JSON.parse(await readFile(path,'utf8'));if(cached.requestHash!==requestHash)cached=null;}catch(error){if(error.code!=='ENOENT')throw error;}
 if(cached){cacheHits++;return cached;}
 if(Date.now()>deadline||calls>=960)throw new Error('Trial time or request limit reached; stop rented Pod after saving results');
 calls++;const started=performance.now();
 const reply=await fetch(new URL('/api/chat',endpoint),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:modelName,stream:false,think:false,format,messages,keep_alive:'10m',options}),signal:AbortSignal.timeout(180000)});
 if(!reply.ok)throw new Error('GPU model returned HTTP '+reply.status);
 const result=await reply.json();if(result.done_reason==='length')throw new Error('Model output was truncated');
 const value={requestHash,value:JSON.parse(result.message.content),ms:Math.round(performance.now()-started),timings:{totalNs:result.total_duration,promptTokens:result.prompt_eval_count,outputTokens:result.eval_count}};
 await atomic(path,value);return value;
}
try{
 for(const item of cases){
  if(Date.now()>deadline)throw new Error('Rental time budget reached; stop the Pod now');
  const prepared=JSON.parse(await readFile(resolve(root,item.id+'.json'),'utf8'));
  if(hash(prepared.snapshot)!==hash(snapshot()))throw new Error('Index changed since preparation; do not compare different evidence snapshots');
  const started=performance.now(),startCalls=calls,startCacheHits=cacheHits;
  const interpretation=await inference(expansionPrompt(prepared.query),expansionSchema,resolve(root,item.id+'.interpretation.json'));
  const expansion=validateExpansion(interpretation.value),pool=new Map();
  const add=(id,weight,candidate=null)=>{const key=workKey(id),old=pool.get(key);if(old){old.weight+=weight;}else pool.set(key,{id,weight,candidate});};
  prepared.candidates.forEach((candidate,i)=>add(candidate.id,1/(60+i+1),candidate));
  const phraseHits=phraseCandidates(cache,expansion.phrases);
  phraseHits.forEach((id,i)=>add(id,1/(30+i+1)));
  const expandedQueries=[...new Set(expansion.queries)].filter(q=>normalize(q)!==normalize(prepared.query));
  for(const query of expandedQueries){
   if(Date.now()>deadline)throw new Error('Rental time budget reached; stop the Pod now');
   const result=await local.search(query);
   result.results.slice(0,60).forEach((row,i)=>add(row.id,1/(60+i+1)));
  }
  const guesses=new Set(expansion.titles.map(titleKey));
  for(const row of allTitles)if(guesses.has(titleKey(row.title)))add(row.id,0.04);
  const [vector]=await embed([prepared.query]);
  const corpus=dialogueCorpus(cache,prepared.query);
  const candidates=retainBaselineCandidates([...pool.values()],prepared.candidates.map(row=>row.id),workKey)
   .map(row=>row.candidate||evidenceFor(catalogue,index,row.id,vector,{query:prepared.query,corpus}));
  if(hash(prepared.snapshot)!==hash(snapshot()))throw new Error('Index changed during expansion; no result was scored');
  await atomic(resolve(root,item.id+'.expanded.json'),{snapshot:prepared.snapshot,expansion,candidates});
  const ordered=shuffled(candidates,item.id),scores=[];let inferenceMs=interpretation.ms;
  for(let start=0;start<ordered.length;start+=4){
   const batch=ordered.slice(start,start+4);
   const payload=batch.map(({id,title,year,director,plot,subtitles})=>({id,title,year,director,plot:plot.slice(0,2400),subtitles:subtitles.slice(0,2).map(p=>({text:p.text,startMs:p.startMs,endMs:p.endMs,...(p.dialogueReason?{match:p.dialogueReason}:{})}))}));
   const result=await inference(rerankPrompt(prepared.query,payload),scoreSchema,resolve(root,`${item.id}.batch-${start/4}.json`));
   scores.push(...validateScores(result.value,batch));inferenceMs+=result.ms;
  }
  const positions=new Map(candidates.map((row,i)=>[row.id,i]));
  scores.sort((a,b)=>b.score-a.score||positions.get(a.id)-positions.get(b.id));
  const row={id:item.id,cohort:item.cohort||(cases.findIndex(test=>test.id===item.id)<5?'pilot':'held-out'),query:prepared.query,priorManualEnrichment:!!item.priorManualEnrichment,baselineCandidateRecall:prepared.candidates.some(row=>prepared.expectedIds.includes(row.id)),expandedCandidateRecall:candidates.some(row=>prepared.expectedIds.includes(row.id)),expansion,baselineRank:prepared.baselineRank,aiRank:rankOf(scores,prepared.expectedIds),baselineMs:prepared.baselineMs,inferenceMs,wallMs:Math.round(performance.now()-started),top:scores.slice(0,10).map(row=>({...row,title:candidates.find(movie=>movie.id===row.id).title}))};
  Object.assign(row,{freshRequests:calls-startCalls,cachedRequests:cacheHits-startCacheHits});
  report.cases.push(row);report.updatedAt=new Date().toISOString();
  report.metrics=Object.fromEntries([1,5,10].map(k=>['top'+k,{baseline:report.cases.filter(row=>row.baselineRank!==null&&row.baselineRank<=k).length,ai:report.cases.filter(row=>row.aiRank!==null&&row.aiRank<=k).length,total:report.cases.length}]));
  const heldOut=report.cases.filter(row=>row.cohort==='held-out');
  report.heldOutMetrics=Object.fromEntries([1,5,10].map(k=>['top'+k,{baseline:heldOut.filter(row=>row.baselineRank!==null&&row.baselineRank<=k).length,ai:heldOut.filter(row=>row.aiRank!==null&&row.aiRank<=k).length,total:heldOut.length}]));
  await atomic(resolve(root,'gpu-results.json'),report);
  console.log(JSON.stringify({...row,top:row.top.slice(0,3)}));
 }
}finally{local.close();cache.close();catalogue.close();index.close();}
