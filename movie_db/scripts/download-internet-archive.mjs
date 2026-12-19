// Downloads one batch of the reviewed Internet Archive plan (data/internet-archive/gap-plan.json)
// straight into the Synology movies share. Resumable; verifies size and MD5 against archive.org metadata.
// Usage: node scripts/download-internet-archive.mjs <batch> [--root "M:\\movies"] [--parallel 2]
import fs from 'node:fs';import {createHash} from 'node:crypto';import {dirname,join} from 'node:path';
const args=process.argv.slice(2),batch=Number(args[0]);
const opt=(n,d)=>{const i=args.indexOf(n);return i>=0?args[i+1]:d};
const root=opt('--root','M:\\movies'),parallel=Number(opt('--parallel','2'));
// Partial files stay outside the library: Jellyfin otherwise scans the folder mid-download and records it as empty.
const partial=opt('--partial',join(dirname(root),'internet-archive-partial'));
const planPath=new URL('../data/internet-archive/gap-plan.json',import.meta.url),statePath=new URL(`../data/internet-archive/batch-${batch}.json`,import.meta.url);
const plan=JSON.parse(fs.readFileSync(planPath,'utf8')).filter(x=>x.batch===batch);
if(!plan.length)throw Error('No films in batch '+batch);
const state=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath,'utf8')):{};
const save=()=>fs.writeFileSync(statePath,JSON.stringify(state,null,1));
const UA={'User-Agent':'film-catalogue-download/1.0'};
const md5=file=>new Promise((ok,no)=>{const h=createHash('md5');fs.createReadStream(file).on('data',d=>h.update(d)).on('end',()=>ok(h.digest('hex'))).on('error',no)});
async function one(x){
  const dest=join(root,x.relativePath),part=join(partial,`${x.movieId}-${x.file.split('/').pop()}.part`);
  if(state[x.movieId]?.status==='done'&&fs.existsSync(dest))return;
  const meta=await (await fetch('https://archive.org/metadata/'+x.item,{headers:UA})).json();
  const info=(meta.files||[]).find(f=>f.name===x.file);if(!info)throw Error('file not in item');
  const size=Number(info.size);fs.mkdirSync(partial,{recursive:true});
  for(let attempt=1;attempt<=5;attempt++){
    const have=fs.existsSync(part)?fs.statSync(part).size:0;
    if(have<size){
      const url=`https://archive.org/download/${encodeURIComponent(x.item)}/${x.file.split('/').map(encodeURIComponent).join('/')}`;
      try{const res=await fetch(url,{headers:{...UA,...(have?{Range:`bytes=${have}-`}:{})},redirect:'follow'});
        if(!(res.status===200||res.status===206))throw Error('HTTP '+res.status);
        const out=fs.createWriteStream(part,{flags:res.status===206?'a':'w'});
        for await(const chunk of res.body){if(!out.write(chunk))await new Promise(r=>out.once('drain',r));}
        await new Promise(r=>out.end(r));
      }catch(e){state[x.movieId]={status:'retrying',error:String(e.message||e),attempt};save();await new Promise(r=>setTimeout(r,10000*attempt));continue;}
    }
    const got=fs.statSync(part).size;if(got!==size){if(got>size)fs.rmSync(part);continue;}
    if(info.md5&&await md5(part)!==info.md5){fs.rmSync(part);state[x.movieId]={status:'retrying',error:'md5 mismatch',attempt};save();continue;}
    fs.mkdirSync(dirname(dest),{recursive:true});fs.renameSync(part,dest);state[x.movieId]={status:'done',relativePath:x.relativePath,bytes:size,at:new Date().toISOString()};save();
    console.log('done',x.title);return;
  }
  state[x.movieId]={status:'failed',error:state[x.movieId]?.error||'size mismatch'};save();console.log('FAILED',x.title,state[x.movieId].error);
}
const queue=[...plan];
await Promise.all(Array.from({length:parallel},async()=>{while(queue.length){const x=queue.shift();try{await one(x);}catch(e){state[x.movieId]={status:'failed',error:String(e.message||e)};save();console.log('FAILED',x.title,e.message);}}}));
const s=Object.values(state);console.log('batch',batch,'done',s.filter(v=>v.status==='done').length,'failed',s.filter(v=>v.status==='failed').length,'of',plan.length);
