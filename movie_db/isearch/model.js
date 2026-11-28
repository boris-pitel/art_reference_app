import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MODEL,REVISION} from './core.js';
const root=fileURLToPath(new URL('..',import.meta.url));
let ready;
export async function embed(texts,{download=false}={}){
 const cached=resolve(root,'data/isearch-model',MODEL,REVISION);
 if(['config.json','tokenizer.json','tokenizer_config.json','onnx/model_quantized.onnx'].every(file=>existsSync(resolve(cached,file))))download=false;
 if(!ready)ready=(async()=>{const {pipeline,env,AutoTokenizer,AutoModel,FeatureExtractionPipeline}=await import('@huggingface/transformers');env.cacheDir=resolve(root,'data/isearch-model');env.allowRemoteModels=download;
  const options={revision:REVISION,dtype:'q8',device:'cpu',local_files_only:!download,session_options:{intraOpNumThreads:4,interOpNumThreads:1}};
  // Explicit components avoid runtime metadata discovery outside the pinned cache.
  if(!download){const localPath=resolve(env.cacheDir,MODEL,REVISION),localOptions={...options,revision:'main'};const [tokenizer,model]=await Promise.all([AutoTokenizer.from_pretrained(localPath,localOptions),AutoModel.from_pretrained(localPath,localOptions)]);return new FeatureExtractionPipeline({task:'feature-extraction',tokenizer,model});}
  return pipeline('feature-extraction',MODEL,options);
 })();
 const extractor=await ready,result=await extractor(texts,{pooling:'mean',normalize:true,truncation:true});
 const size=result.dims.at(-1);return texts.map((_,i)=>Float32Array.from(result.data.subarray(i*size,(i+1)*size)));
}
