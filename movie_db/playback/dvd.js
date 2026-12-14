import {readFile,readdir,stat,realpath,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {win32,join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {synologyRoot,synologyPath,synologyPaths} from '../core/synology.js';

const bad=message=>Object.assign(Error(message),{code:'DVD_REVIEW',statusCode:422});
const within=(root,target)=>{const paths=synologyPaths(root),rel=paths.relative(root,target);return rel&&!rel.startsWith('..'+paths.sep)&&rel!=='..'&&!paths.isAbsolute(rel);};
const bcd=n=>(n>>4)*10+(n&15);
const languageName=code=>{try{return new Intl.DisplayNames(['en'],{type:'language'}).of(code);}catch{return code;}};
const execute=promisify(execFile);
export function createDvdProbe(executable){return async path=>{
 if(!executable)throw bad('DVD media inspection has not been configured.');
 const {stdout}=await execute(executable,['-v','error','-analyzeduration','200000000','-probesize','100000000','-show_entries','stream=index,id,codec_type:format=duration','-of','json',path],{windowsHide:true,timeout:60000,maxBuffer:2*1024*1024});
 const value=JSON.parse(stdout),seconds=Number(value.format?.duration);
 if(!Number.isFinite(seconds)||seconds<=0)throw bad('A DVD part has no reliable duration.');
 const streams=(value.streams||[]).map(s=>({id:Number(s.id),index:s.index,type:{video:'Video',audio:'Audio',subtitle:'Subtitle',data:'Data'}[s.codec_type]}));
 if(streams.some(s=>!Number.isSafeInteger(s.id)||!s.type))throw bad('A DVD contains an unidentified media stream.');
 return {seconds,streams};
};}

// DVD VTSI_MAT and PGC structures: language slots are logical track numbers,
// while PGC subpicture controls map those slots to physical MPEG stream IDs.
export function dvdMetadata(bytes){
 if(bytes.length<0x316||bytes.toString('ascii',0,12)!=='DVDVIDEO-VTS')throw bad('This DVD has unreadable title information.');
 const table=bytes.readUInt32BE(0xcc)*2048;
 if(table<2048||table+16>bytes.length)throw bad('This DVD has an invalid program-chain table.');
 const count=bytes.readUInt16BE(table),programs=[];
 if(!count||count>1000||table+8+count*8>bytes.length)throw bad('This DVD has an invalid program-chain count.');
 for(let n=0;n<count;n++){
  const pgc=table+bytes.readUInt32BE(table+8+n*8+4);
  if(pgc<table||pgc+0xec>bytes.length)throw bad('This DVD has a truncated program chain.');
  const t=[...bytes.subarray(pgc+4,pgc+8)],fps=(t[3]>>6)===1?25:(t[3]>>6)===3?30000/1001:null;
  const seconds=bcd(t[0])*3600+bcd(t[1])*60+bcd(t[2])+(fps?bcd(t[3]&63)/fps:0);
  const languages=new Map(),conflicts=new Set();
  const slots=bytes.readUInt16BE(0x254);if(slots>32)throw bad('This DVD has an invalid subtitle-track count.');
  for(let slot=0;slot<slots;slot++){
   const attr=0x256+slot*6,lang=bytes.toString('ascii',attr+2,attr+4).toLowerCase(),control=bytes.readUInt32BE(pgc+0x1c+slot*4);
   if(!(control>>>31)||!((bytes[attr]&3)===1)||!/^[a-z]{2}$/.test(lang))continue;
   // A widescreen disc may have different physical tracks for its display modes.
   const physical=(bytes[0x200]&12)===12?[control>>>16&31]:[control>>>24&31];
   for(const p of new Set(physical)){const id=0x20+p;if(conflicts.has(id))continue;const old=languages.get(id);if(old&&old!==lang){languages.delete(id);conflicts.add(id);}else languages.set(id,lang);}
  }
  const cells=bytes[pgc+3],cellTable=bytes.readUInt16BE(pgc+0xe8);let angles=false;
  if(cellTable){if(pgc+cellTable+cells*24>bytes.length)throw bad('This DVD has a truncated cell table.');for(let cell=0;cell<cells;cell++)if((bytes[pgc+cellTable+cell*24]>>4&3)===1)angles=true;}
  programs.push({seconds,cells,languages,angles});
 }
 programs.sort((a,b)=>b.seconds-a.seconds);
 return {languages:programs[0].languages,programs};
}

export function matchDvdStreams(actual,reported,languages){
 const expected=[...reported].filter(x=>!x.IsExternal).sort((a,b)=>a.Index-b.Index);
 const unused=[...actual],matched=[];
 for(const [index,slot] of expected.entries()){
  const next=unused.findIndex(s=>s.type===slot.Type);
  if(slot.Index!==index||next<0)throw bad('This DVD’s track order needs review before subtitles can be prepared.');
  const [stream]=unused.splice(next,1);matched.push({...stream,index,language:languages.get(stream.id)||''});
 }
 if(unused.some(s=>s.type!=='Data'||s.id!==0x1bf))throw bad('This DVD has additional tracks that need a playback review.');
 return matched;
}

const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
export function dvdConcat(streams,files){
 if(!streams.length||!files.length||files.some(x=>!x.path.startsWith('/')||/[\r\n\x00]/.test(x.path)))throw bad('This DVD has invalid playback paths.');
 return 'ffconcat version 1.0\n'+streams.map(s=>'stream\nexact_stream_id 0x'+s.id.toString(16)+'\n').join('')+
  files.map(f=>'file '+quote(f.path)+'\noption analyzeduration 200000000\noption probesize 100000000\n'+(f.duration?'duration '+f.duration+'\n':'')).join('');
}

export function createDvdPreparation({mediaRoot=synologyRoot,jellyfinMediaRoot='/media/movies',cacheRoot,stateRoot,probe,probePath}={}){
 const paths=synologyPaths(mediaRoot);
 probe??=createDvdProbe(probePath);
 const prepared=new Map(),pending=new Map(),lastStatus=new Map(),failures=new Map();
 async function record(row,value){if(!stateRoot||!Number.isSafeInteger(row.id))return;
  const signature=JSON.stringify(value);if(lastStatus.get(row.id)===signature)return;
  await mkdir(stateRoot,{recursive:true});const target=join(stateRoot,'status-'+row.id+'.json'),temporary=target+'.'+randomBytes(8).toString('hex')+'.tmp';
  await writeFile(temporary,JSON.stringify({fileId:row.id,movieId:row.movie_id,title:row.title||'DVD film',...value,checkedAt:new Date().toISOString()}),{flag:'wx'});await rename(temporary,target);lastStatus.set(row.id,signature);
 }
 async function inspect(row,source,{metadataOnly=false}={}){
  const file=synologyPath(row.relative_path,mediaRoot);
  if(!/\\VIDEO_TS\\VIDEO_TS\.IFO$/i.test(file.relative))return null;
  if(!Array.isArray(source.MediaStreams))throw bad('This DVD has no media-stream information.');
  const normalizePath=value=>String(value||'').replaceAll('\\','/').normalize('NFC').replace(/\/VIDEO_TS(?:\/VIDEO_TS\.IFO)?\/?$/i,'').replace(/\/$/,'').toLowerCase();
  const expectedPath=jellyfinMediaRoot.replace(/\/$/,'')+'/'+win32.dirname(win32.dirname(file.relative)).replaceAll('\\','/');
  if(normalizePath(source.Path)!==normalizePath(expectedPath))throw bad('The movie server selected a different DVD edition.');
  const [base,dvdRoot]=await Promise.all([realpath(mediaRoot),realpath(paths.dirname(file.path))]);
  if(!within(base,dvdRoot))throw bad('The DVD folder resolves outside the movie library.');
  const entries=await readdir(dvdRoot),sets=new Map();
  for(const name of entries){const m=/^VTS_(\d{2})_([1-9])\.VOB$/i.exec(name);if(m){if(!sets.has(m[1]))sets.set(m[1],[]);sets.get(m[1]).push({name,part:Number(m[2])});}}
  if(!sets.size)throw bad('This DVD contains no title video files.');
  const candidates=[];
  for(const [set,parts] of sets){const ifoPath=await realpath(paths.join(dvdRoot,`VTS_${set}_0.IFO`));if(!within(dvdRoot,ifoPath))throw bad('DVD title information resolves outside its folder.');const ifo=await readFile(ifoPath),metadata=dvdMetadata(ifo);candidates.push({set,parts,ifo,metadata,seconds:metadata.programs[0].seconds});}
  const reportedSeconds=Number(source.RunTimeTicks)/1e7;
  const distance=c=>Number.isFinite(reportedSeconds)&&reportedSeconds>0?Math.abs(c.seconds-reportedSeconds):-c.seconds;
  candidates.sort((a,b)=>distance(a)-distance(b));
  const longest=[...candidates].sort((a,b)=>b.seconds-a.seconds);
  const clearLongest=longest.length===1||longest[1].seconds<longest[0].seconds*.8;
  const reliableReportedMatch=candidates.length>1&&Number.isFinite(reportedSeconds)&&reportedSeconds>0&&candidates[0]===longest[0]&&distance(candidates[0])<=Math.max(300,reportedSeconds*.05)&&distance(candidates[1])-distance(candidates[0])>=60;
  if(!clearLongest&&!reliableReportedMatch){const error=bad('This DVD’s main title cannot be identified unambiguously.');error.details={reportedSeconds,candidates:candidates.map(c=>({set:c.set,seconds:c.seconds,parts:c.parts.length}))};throw error;}
  const selected=longest[0];
  const {set,parts,ifo,metadata}=selected;parts.sort((a,b)=>a.part-b.part);
  if(metadata.programs[0].angles)throw bad('This DVD uses multiple camera angles and needs a playback review.');
  if(parts.some((p,i)=>p.part!==i+1))throw bad('A video part is missing from this DVD.');
  if(metadataOnly)return {set,seconds:selected.seconds,programs:metadata.programs.length,parts:parts.length};
  const info=await Promise.all(parts.map(async p=>{const path=paths.join(dvdRoot,p.name),actual=await realpath(path);if(!within(dvdRoot,actual))throw bad('A DVD part resolves outside its folder.');const s=await stat(actual);if(!s.isFile()||!s.size)throw bad('A DVD video part is empty.');return {...p,path:actual,size:s.size,mtimeMs:s.mtimeMs};}));
  const streamSignature=source.MediaStreams.map(s=>({Index:s.Index,Type:s.Type,Codec:s.Codec,Language:s.Language,IsExternal:!!s.IsExternal}));
  const key=createHash('sha256').update(JSON.stringify([1,row.relative_path,ifo.toString('hex'),info.map(x=>[x.name,x.size,x.mtimeMs]),streamSignature])).digest('hex');
  let value=prepared.get(key);
  const planPath=stateRoot&&join(stateRoot,'plan-'+key+'.json');
  if(!value&&planPath)try{const saved=JSON.parse(await readFile(planPath,'utf8'));if(saved.key===key)value=saved;}catch(e){if(e.code!=='ENOENT')throw e;}
  if(!value){
   const probes=[];for(const part of info)probes.push(await probe(part.path));
   const union=[...new Map(probes.flatMap(p=>p.streams).map(s=>[s.id,s])).values()];
   const streams=matchDvdStreams(union,source.MediaStreams,metadata.languages);
   const expected=new Map(streams.map(s=>[s.id,s.type]));
   if(probes.some(p=>p.streams.some(s=>!(s.type==='Data'&&s.id===0x1bf)&&expected.get(s.id)!==s.type)))throw bad('DVD parts contain inconsistent stream identifiers.');
   const seconds=probes.reduce((n,p)=>n+p.seconds,0);
   if(Math.abs(seconds-metadata.programs[0].seconds)>Math.max(2,seconds*.002))throw bad('DVD video-part durations do not agree with its program chain.');
   value={key,streams,parts:info.map((p,i)=>({...p,duration:probes[i].seconds})),seconds,labels:Object.fromEntries(streams.filter(s=>s.language).map(s=>[s.index,languageName(s.language)+' (DVD)']))};
   if(planPath){await mkdir(stateRoot,{recursive:true});await writeFile(planPath,JSON.stringify(value));}
  }
  prepared.set(key,value);
  return value;
 }
 async function prepare(row,source,{write=true}={}){
  const lock=row.relative_path+'|'+write+'|'+JSON.stringify(source.MediaStreams?.map(s=>[s.Index,s.Type,s.Codec,s.Language,!!s.IsExternal]));
  const failed=failures.get(lock);if(failed?.until>Date.now())throw failed.error;
  if(pending.has(lock))return pending.get(lock);
  const task=(async()=>{const plan=await inspect(row,source);if(!plan||!write)return plan;
   if(!cacheRoot||!stateRoot)throw bad('Automatic DVD preparation has not been configured.');
   const id=String(source.Id||'').replaceAll('-','').toLowerCase();if(!/^[a-f0-9]{32}$/.test(id))throw bad('This DVD has an invalid media identifier.');
   const cacheBase=await realpath(cacheRoot),destination=paths.join(cacheBase,id+'.concat');
   const files=plan.parts.map(p=>({path:jellyfinMediaRoot.replace(/\/$/,'')+'/'+paths.relative(mediaRoot,p.path).replaceAll('\\','/'),duration:p.duration}));
   const content=dvdConcat(plan.streams,files);let old;try{const actual=await realpath(destination);if(!within(cacheBase,actual))throw bad('The playback cache resolves outside its folder.');old=await readFile(destination,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
   if(old!==content){
    await mkdir(stateRoot,{recursive:true});
    if(old){const backup=join(stateRoot,id+'-'+createHash('sha256').update(old).digest('hex').slice(0,16)+'.concat');await writeFile(backup,old,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});}
    const temporary=paths.join(cacheBase,id+'.frame-'+randomBytes(8).toString('hex')+'.tmp');
    try{await writeFile(temporary,content,{flag:'wx'});await rename(temporary,destination);}finally{await unlink(temporary).catch(e=>{if(e.code!=='ENOENT')throw e;});}
   }
   return plan;
  })().then(async plan=>{failures.delete(lock);if(plan)await record(row,{state:write?'ready':'checked',languages:[...new Set(Object.values(plan.labels))],parts:plan.parts.length,seconds:plan.seconds});return plan;}).catch(async error=>{failures.set(lock,{error,until:Date.now()+300000});await record(row,{state:'needs-review',errorCode:/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'DVD_FAILURE',reason:error.code==='DVD_REVIEW'?error.message:['EACCES','EPERM'].includes(error.code)?'Kino Lantern cannot update the DVD playback cache.':'DVD inspection did not finish. Try again later.'});throw error;}).finally(()=>pending.delete(lock));pending.set(lock,task);return task;
 }
 return {prepare,inspect,retry(row){for(const key of failures.keys())if(key.startsWith(row.relative_path+'|'))failures.delete(key);},async status(){if(!stateRoot)return [];let names;try{names=await readdir(stateRoot);}catch(e){if(e.code==='ENOENT')return [];throw e;}const rows=[];for(const name of names.filter(n=>/^status-\d+\.json$/.test(n))){try{rows.push(JSON.parse(await readFile(join(stateRoot,name),'utf8')));}catch{}}return rows.sort((a,b)=>a.title.localeCompare(b.title));}};
}
