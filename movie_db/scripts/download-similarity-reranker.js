import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
const model='cross-encoder/stsb-distilroberta-base';
const response=await fetch('https://huggingface.co/api/models/'+model+'?blobs=true');if(!response.ok)throw new Error('Model metadata HTTP '+response.status);
const metadata=await response.json(),revision=metadata.sha;
if(!/^[a-f0-9]{40}$/.test(revision))throw new Error('Invalid model revision');
const folder=resolve('data/similarity-model',model,revision),files=[];
for(const name of ['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','onnx/model_quint8_avx2.onnx']){
 const remote=metadata.siblings.find(file=>file.rfilename===name);if(!remote)throw new Error('Missing file '+name);
 const target=name.endsWith('.onnx')?'onnx/model_quantized.onnx':name,path=resolve(folder,target);await mkdir(dirname(path),{recursive:true});
 let bytes;try{bytes=await readFile(path);}catch{}
 const expected=remote.lfs?.sha256;
 if(!bytes||(expected&&createHash('sha256').update(bytes).digest('hex')!==expected)){
  const download=await fetch('https://huggingface.co/'+model+'/resolve/'+revision+'/'+name);if(!download.ok)throw new Error(name+' HTTP '+download.status);
  bytes=Buffer.from(await download.arrayBuffer());
  if(expected&&createHash('sha256').update(bytes).digest('hex')!==expected)throw new Error('Checksum mismatch '+name);
  await writeFile(path,bytes);
 }
 files.push({name,target,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});console.log(name+': '+bytes.length+' bytes');
}
await writeFile(resolve('data/similarity-model','manifest.json'),JSON.stringify({model,revision,folder,files,source:'https://huggingface.co/'+model,downloadedAt:new Date().toISOString()},null,2));
