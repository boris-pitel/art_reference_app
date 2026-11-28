import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));let ready;
export async function pairScores(reference,passages){
 ready??=(async()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'data/similarity-model/manifest.json'),'utf8'));
  const {AutoTokenizer,AutoModelForSequenceClassification,env}=await import('@huggingface/transformers');env.allowRemoteModels=false;
  const options={local_files_only:true,dtype:'q8',device:'cpu',session_options:{intraOpNumThreads:4,interOpNumThreads:1}};
  const folder=resolve(root,'data/similarity-model',manifest.model,manifest.revision);
  const [tokenizer,model]=await Promise.all([AutoTokenizer.from_pretrained(folder,options),AutoModelForSequenceClassification.from_pretrained(folder,options)]);
  return {tokenizer,model};
 })();
 const {tokenizer,model}=await ready,scores=[];
 // Transformers.js truncates the concatenated pair at the end. Budget each
 // side explicitly so a long reference cannot erase the candidate entirely.
 const bounded=text=>{const ids=Array.from(tokenizer.encode(text,{add_special_tokens:false})).slice(0,180);return ids.length?tokenizer.decode(ids,{skip_special_tokens:true}):'';};
 const source=bounded(reference);
 for(let start=0;start<passages.length;start+=4){const batch=passages.slice(start,start+4).map(bounded),inputs=await tokenizer(batch.map(()=>source),{text_pair:batch,padding:true,truncation:true,max_length:384}),output=await model(inputs);
  for(let i=0;i<batch.length;i++)scores.push(batch[i].trim()?1/(1+Math.exp(-output.logits.data[i])):0);}
 return scores;
}
