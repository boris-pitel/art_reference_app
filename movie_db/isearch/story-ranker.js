import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export const RANKER_MODEL='Xenova/ms-marco-MiniLM-L-6-v2';
export const RANKER_REVISION='a09144355adeed5f58c8ed011d209bf8ee5a1fec';
const root=fileURLToPath(new URL('..',import.meta.url));
let ready;
export function rankerAvailable(){return ['config.json','tokenizer.json','tokenizer_config.json','onnx/model_quantized.onnx'].every(file=>existsSync(resolve(root,'data/story-ranker',RANKER_MODEL,RANKER_REVISION,file)));}
export async function scoreStoryPairs(query,plots,{download=false,batchSize=8,maxLength=256}={}){
 if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>32)throw new Error('Invalid ranker batch size');
 if(!Number.isSafeInteger(maxLength)||maxLength<64||maxLength>512)throw new Error('Invalid ranker sequence length');
 if(!plots.length)return [];
 if(!download&&!rankerAvailable())throw Object.assign(new Error('Story ranking model needs local setup.'),{code:'STORY_MODEL_MISSING'});
 if(!ready)ready=(async()=>{
  const {AutoTokenizer,AutoModelForSequenceClassification,env}=await import('@huggingface/transformers');
  env.cacheDir=resolve(root,'data/story-ranker');env.allowRemoteModels=download&&!rankerAvailable();
  const local=rankerAvailable(),path=local?resolve(env.cacheDir,RANKER_MODEL,RANKER_REVISION):RANKER_MODEL;
  const options={revision:local?'main':RANKER_REVISION,local_files_only:local||!download,dtype:'q8',device:'cpu',session_options:{intraOpNumThreads:4,interOpNumThreads:1}};
  const [tokenizer,model]=await Promise.all([AutoTokenizer.from_pretrained(path,options),AutoModelForSequenceClassification.from_pretrained(path,options)]);
  return {tokenizer,model};
 })();
 const {tokenizer,model}=await ready,scores=new Array(plots.length),ordered=plots.map((text,id)=>({text,id})).sort((a,b)=>a.text.length-b.text.length);
 for(let start=0;start<ordered.length;start+=batchSize){
  const rows=ordered.slice(start,start+batchSize),batch=rows.map(row=>row.text);
  const inputs=await tokenizer(batch.map(()=>query),{text_pair:batch,padding:true,truncation:true,max_length:maxLength});
  const result=await model(inputs),values=Array.from(result.logits.data);
  if(values.length!==batch.length||values.some(value=>!Number.isFinite(value)))throw new Error('Invalid story ranker output');
  rows.forEach((row,i)=>{scores[row.id]=values[i];});
 }
 return scores;
}
