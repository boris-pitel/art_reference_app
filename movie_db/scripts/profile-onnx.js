// Local-only diagnostic. Uses Frame's pinned model and cached subtitle passages.
// Timing session.run includes the native binding and tensor transfer, not just CPU kernels.
import {DatabaseSync} from 'node:sqlite';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MODEL,REVISION} from '../isearch/core.js';
import {subtitleDocuments} from '../subtitles/store.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const args=new Map(process.argv.slice(2).map(arg=>arg.replace(/^--/,'').split('=')));
function integer(name,fallback,min,max){
 const value=Number(args.get(name)??fallback);
 if(!Number.isInteger(value)||value<min||value>max)throw new Error(`--${name} must be an integer from ${min} to ${max}`);
 return value;
}
const batchSize=integer('batch-size',16,1,64),limit=integer('limit',64,1,512),repeats=integer('repeats',3,1,10);
const threads=integer('threads',4,1,16),movieId=args.has('movie-id')?integer('movie-id',0,1,10000000):null;
const db=new DatabaseSync(resolve(root,'data/isearch.sqlite'),{readOnly:true});
let track;
try{
 track=movieId?db.prepare("SELECT * FROM subtitle_tracks WHERE movie_id=? AND language='en' LIMIT 1").get(movieId):
  db.prepare("SELECT * FROM subtitle_tracks WHERE language='en' AND length(cues_json) BETWEEN 100000 AND 160000 LIMIT 1").get();
}finally{db.close();}
if(!track)throw new Error('No cached subtitle track found. Supply --movie-id=<catalogue ID>.');
const splitStart=performance.now();
const cues=JSON.parse(track.cues_json);
const docs=subtitleDocuments({id:track.movie_id,title:track.title,year:track.year},track,cues).slice(0,limit);
const splitMs=performance.now()-splitStart;
if(!docs.length)throw new Error('The cached track has no passages.');

const loadStart=performance.now();
const {env,AutoTokenizer,AutoModel,FeatureExtractionPipeline}=await import('@huggingface/transformers');
env.allowRemoteModels=false;
const localPath=resolve(root,'data/isearch-model',MODEL,REVISION);
const options={revision:'main',local_files_only:true,dtype:'q8',device:'cpu',
 session_options:{intraOpNumThreads:threads,interOpNumThreads:1}};
const [tokenizer,model]=await Promise.all([AutoTokenizer.from_pretrained(localPath,options),AutoModel.from_pretrained(localPath,options)]);
const loadMs=performance.now()-loadStart;
let active;
for(const [name,session] of Object.entries(model.sessions)){
 const run=session.run.bind(session);
 session.run=async(...inputs)=>{
  const start=performance.now(),cpu=process.cpuUsage();
  try{return await run(...inputs);}
  finally{
   if(active){const usage=process.cpuUsage(cpu);active.onnx.push({session:name,ms:performance.now()-start,cpuMs:(usage.user+usage.system)/1000});}
  }
 };
}
const extractor=new FeatureExtractionPipeline({task:'feature-extraction',tokenizer,model});
extractor.tokenizer=(...inputs)=>{
 const start=performance.now(),result=tokenizer(...inputs);
 if(active){active.tokenizeMs+=performance.now()-start;active.inputShape=result.input_ids.dims;
  active.realTokens=Array.from(result.attention_mask.data).reduce((sum,value)=>sum+Number(value),0);}
 return result;
};
extractor.model=async(...inputs)=>{
 const start=performance.now();try{return await model(...inputs);}finally{if(active)active.modelMs+=performance.now()-start;}
};
async function measure(texts){
 active={passages:texts.length,tokenizeMs:0,modelMs:0,onnx:[]};
 const start=performance.now();
 try{
  const result=await extractor(texts,{pooling:'mean',normalize:true});
  // Include the same final Float32Array copy used by Frame's embed().
  const size=result.dims.at(-1);
  texts.map((_,i)=>Float32Array.from(result.data.subarray(i*size,(i+1)*size)));
  const totalMs=performance.now()-start,row=active;
  row.onnxMs=row.onnx.reduce((sum,call)=>sum+call.ms,0);
  row.postprocessMs=Math.max(0,totalMs-row.tokenizeMs-row.modelMs);
  row.modelWrapperMs=Math.max(0,row.modelMs-row.onnxMs);
  row.totalMs=totalMs;return row;
 }finally{active=null;}
}
const rounds=[];
let warmup;
try{
 warmup=await measure(docs.slice(0,batchSize).map(doc=>doc.text));
 for(let repeat=0;repeat<repeats;repeat++){
  const batches=[];
  for(let start=0;start<docs.length;start+=batchSize)batches.push(await measure(docs.slice(start,start+batchSize).map(doc=>doc.text)));
  const sum=key=>batches.reduce((total,batch)=>total+batch[key],0);
  const summary={repeat:repeat+1,passages:docs.length,calls:batches.reduce((n,b)=>n+b.onnx.length,0),
   tokenizeMs:sum('tokenizeMs'),onnxMs:sum('onnxMs'),modelWrapperMs:sum('modelWrapperMs'),postprocessMs:sum('postprocessMs'),totalMs:sum('totalMs')};
  rounds.push({...summary,batches});console.log(JSON.stringify(summary));
 }
}finally{await model.dispose();}
const report={createdAt:new Date().toISOString(),model:MODEL,revision:REVISION,device:'cpu',dtype:'q8',threads,
 node:process.version,platform:process.platform,batchSize,repeats,movie:{id:track.movie_id,title:track.title,year:track.year},
 splitMs,loadMs,warmup,rounds,note:'Wall time at ONNX session.run boundary includes native binding and tensor transfer. CPU time is process-wide. Importer and other system activity can affect results.'};
const folder=resolve(root,'data/diagnostics');await mkdir(folder,{recursive:true});
const output=resolve(folder,`onnx-${Date.now()}.json`);await writeFile(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({report:output,loadMs,splitMs,warmupMs:warmup.totalMs}));
