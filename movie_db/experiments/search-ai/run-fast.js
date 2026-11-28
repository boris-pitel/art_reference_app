// Experiment only. Never imported by Frame's server or search worker.
import {readFile,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {titleGroups} from '../../core/title-groups.js';
import {rerankPrompt,scoreSchema,validateScores,shuffled,hash,modelName} from './evidence.js';
const root='data/ai-search-fast/',source='data/ai-search-trial-v4-frozen/';
const endpoint=new URL(process.env.FRAME_TRIAL_OLLAMA_URL||'http://127.0.0.1:11435');
if(endpoint.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)||endpoint.username||endpoint.password)throw new Error('Use the private SSH model forward');
const input=JSON.parse(await readFile(root+'input.json','utf8')),audit=JSON.parse(await readFile(root+'audit.json','utf8'));
if(audit.inputHash!==hash(input))throw new Error('Candidate input changed');
const scores=JSON.parse(await readFile(root+'scores.json','utf8')),budget=JSON.parse(await readFile(root+'budget.json','utf8'));
const deadline=Date.parse(budget.stopBefore);
if(!(budget.maxSpendUsd>0&&budget.maxSpendUsd<=1.09)||!Number.isFinite(deadline)||Date.now()>=deadline)throw new Error('Missing or expired bounded rental budget');
const catalogue=new DatabaseSync(source+'movies.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director FROM movies').all(),groups=titleGroups(catalogue,movies);
const tags=await fetch(new URL('/api/tags',endpoint)).then(reply=>reply.json()),model=tags.models?.find(row=>row.name===modelName);
if(model?.digest!=='bdbd181c33f2ed1b31c972991882db3cf4d192569092138a7d29e973cd9debe8')throw new Error('The comparison needs the original model weights');
const report={protocol:'v5b-separated-plots-bge30-required-score-keys',inputHash:audit.inputHash,model:modelName,digest:model.digest,reranker:{model:scores.model,revision:scores.revision},startedAt:new Date().toISOString(),cases:[]};
try{
 for(const item of input){
  if(Date.now()+120000>=deadline)throw new Error('Rental deadline near; stop the Pod');
  const measured=scores.cases.find(row=>row.id===item.id),expected=audit.cases.find(row=>row.id===item.id);
  if(!measured||measured.scores.length!==item.candidates.length)throw new Error('Incomplete ranker results');
  const byId=new Map(item.candidates.map(row=>[row.id,row])),seen=new Set();
  for(const row of measured.scores)if(!byId.has(row.id)||seen.has(row.id)||!Number.isFinite(row.score))throw new Error('Invalid ranker candidate');else seen.add(row.id);
  const sorted=[...measured.scores].sort((a,b)=>b.score-a.score||a.id-b.id),shortlist=sorted.slice(0,30).map(row=>byId.get(row.id));
  const ordered=shuffled(shortlist,item.id),allScores=[];let llmMs=0;
  for(let batch=0;batch<2;batch++){
  const payload=ordered.slice(batch*15,(batch+1)*15).map(({id,title,year,director,plot})=>({id,title,year,director,plot}));
  const messages=rerankPrompt(item.query,payload);
  messages[0].content=messages[0].content.replace('Return JSON only with results: [{id,score,reason}]. Reasons must be short and grounded in supplied evidence.','Return one JSON object keyed by the supplied candidate IDs. Every key must contain score and reason. Reasons must be short and grounded in supplied evidence.');
  const format={type:'object',properties:Object.fromEntries(payload.map(row=>[String(row.id),{type:'object',properties:{score:{type:'number',minimum:0,maximum:100},reason:{type:'string'}},required:['score','reason'],additionalProperties:false}])),required:payload.map(row=>String(row.id)),additionalProperties:false};
  const options={temperature:0,seed:42,num_ctx:16384,num_predict:3072},requestHash=hash([model.digest,messages,options,format]);
  const path=root+item.id+'.keyed-'+batch+'.json';let result;
  try{result=JSON.parse(await readFile(path,'utf8'));if(result.requestHash!==requestHash)result=null;}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!result){
   const started=performance.now(),reply=await fetch(new URL('/api/chat',endpoint),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:modelName,stream:false,think:false,format,messages,keep_alive:'10m',options}),signal:AbortSignal.timeout(120000)});
   if(!reply.ok)throw new Error('Model HTTP '+reply.status);const response=await reply.json();if(response.done_reason==='length')throw new Error('Truncated model response');
   const keyed=JSON.parse(response.message.content),expectedKeys=payload.map(row=>String(row.id));
   if(Object.keys(keyed).length!==payload.length||Object.keys(keyed).some(key=>!expectedKeys.includes(key)))throw new Error('Unexpected candidate score keys');
   result={requestHash,ms:Math.round(performance.now()-started),value:{results:payload.map(row=>({id:row.id,score:keyed[String(row.id)]?.score,reason:keyed[String(row.id)]?.reason}))},promptTokens:response.prompt_eval_count,outputTokens:response.eval_count};
   validateScores(result.value,payload);await writeFile(path,JSON.stringify(result,null,2));
  }
  allScores.push(...validateScores(result.value,payload));llmMs+=result.ms;
  }
  const ranked=allScores.sort((a,b)=>b.score-a.score||sorted.findIndex(row=>row.id===a.id)-sorted.findIndex(row=>row.id===b.id));
  const rank=list=>{const i=list.findIndex(row=>expected.expectedWorks.includes(groups.workId(row.id)));return i<0?null:i+1;};
  const row={id:item.id,query:item.query,baselineRank:expected.baselineRank,recalled:expected.recalled,rankerRank:rank(sorted),aiRank:rank(ranked),retrievalMs:expected.retrievalMs,rankerMs:measured.ms,llmMs,totalMs:expected.retrievalMs+measured.ms+llmMs,candidateCount:item.candidates.length,llmCandidates:shortlist.length,llmCalls:2,top:ranked.slice(0,5).map(row=>({...row,title:byId.get(row.id).title}))};
  report.cases.push(row);await writeFile(root+'results.json',JSON.stringify(report,null,2));console.log(JSON.stringify(row));
 }
}finally{catalogue.close();}
