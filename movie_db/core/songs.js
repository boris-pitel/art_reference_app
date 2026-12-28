// The song library. It is kept apart from the film catalogue: albums live in their own list, data/songs.json,
// which scripts/song-import.mjs builds from the album.json beside each album's files.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {appendFile,readFile,rename,stat,writeFile} from 'node:fs/promises';
import {extname,posix,resolve,win32} from 'node:path';
import {pipeline} from 'node:stream/promises';

export const audioTypes={'.mp3':'audio/mpeg','.m4a':'audio/mp4','.flac':'audio/flac','.ogg':'audio/ogg','.wav':'audio/wav'};
// A filmed concert is kept beside the songs and played with its picture.
export const videoTypes={'.mp4':'video/mp4'};
export const mediaType=file=>{const kind=extname(file).toLowerCase();return audioTypes[kind]??videoTypes[kind];};
export const isVideo=file=>Object.hasOwn(videoTypes,extname(file).toLowerCase());
const imageTypes={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png'};
const missing=message=>Object.assign(Error(message),{statusCode:404});

// Older Russian tags are often Windows-1251 text read as Western European: "Æóðàâëè" for "Журавли".
export function repairCyrillic(text){
 if(typeof text!=='string'||/[\u0400-\u04ff]/.test(text)||[...text].some(c=>c.codePointAt(0)>255))return text;
 const letters=text.match(/\p{L}/gu)??[],high=letters.filter(c=>c>='\u00c0');
 if(high.length<3||high.length<letters.length*0.6)return text;
 return new TextDecoder('windows-1251').decode(Buffer.from(text,'latin1'));
}
// Windows and the Mac both have to be able to read the name.
export function safeName(text){
 return text.normalize('NFC').replace(/[\x00-\x1f<>:"/\\|?*]/g,' ').replace(/\s+/g,' ').trim().replace(/[. ]+$/,'')||'Без названия';
}
export const albumId=folder=>createHash('sha256').update(folder.normalize('NFC')).digest('hex').slice(0,12);
export function albumPath(root,folder,file){
 const parts=[...folder.split('/'),file];
 if(parts.some(part=>!part||part==='.'||part==='..'||/[\\/\x00]/.test(part)))throw missing('Song not found');
 return (root.startsWith('/')?posix:win32).join(root,...parts);
}
// One range only, which is what browsers ask for when a listener moves along a song.
export function parseRange(header,size){
 const match=/^bytes=(\d*)-(\d*)$/.exec(header??'');
 if(!match||!match[1]&&!match[2])return null;
 const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2])),end=match[1]&&match[2]?Math.min(Number(match[2]),size-1):size-1;
 return start>end||start>=size?'invalid':{start,end};
}

// Reads a list again only after it has changed.
function watched(path,empty){
 let cached={stamp:'',value:empty};
 return async()=>{
  let details;try{details=await stat(path);}catch{return empty;}
  const stamp=details.mtimeMs+':'+details.size;
  if(stamp!==cached.stamp)cached={stamp,value:JSON.parse(await readFile(path,'utf8'))};
  return cached.value;
 };
}
// A text as the listener corrected it: [second, line] pairs. Emptied lines are left out.
export function readCorrection(lines){
 const wrong=message=>Object.assign(Error(message),{statusCode:400});
 if(!Array.isArray(lines)||lines.length>1000)throw wrong('The text could not be read.');
 return lines.map(line=>{
  if(!Array.isArray(line)||!Number.isFinite(line[0])||line[0]<0||line[0]>86400||typeof line[1]!=='string')throw wrong('The text could not be read.');
  const text=line[1].normalize('NFC').replace(/[\x00-\x1f\s]+/g,' ').trim();if(text.length>500)throw wrong('One line is too long. Please split it.');
  return [Math.round(line[0]),text];
 }).filter(([,text])=>text);
}
// The classical music section is a second library of the same kind, with its own list and address.
export function createSongs({configPath,libraryPath,textsPath,correctionsPath,notesPath,poemsPath,address='/api/songs',rootOverride=process.env.FRAME_SONGS_ROOT}){
 const library=watched(libraryPath,{albums:[]}),heard=textsPath?watched(textsPath,{texts:{}}):async()=>({texts:{}}),corrections=correctionsPath?watched(correctionsPath,{songs:{}}):async()=>({songs:{}}),poems=poemsPath?watched(poemsPath,{poems:{},songs:{}}):async()=>({poems:{},songs:{}}),notes=notesPath?watched(notesPath,{articles:{},pieces:{}}):async()=>({articles:{},pieces:{}});
 // Corrections have a file of their own, so the computer's continuing work can never replace them.
 // Every change is also added to a history file, from which an earlier version can be brought back.
 let saving=Promise.resolve();
 function saveCorrection(id,lines){
  const work=saving.then(async()=>{
   const songs={...(await corrections()).songs},at=new Date().toISOString();
   if(lines)songs[id]={at,lines};else delete songs[id];
   await appendFile(correctionsPath.replace(/\.json$/,'')+'-history.jsonl',JSON.stringify({id,at,lines})+'\n');
   await writeFile(correctionsPath+'.new',JSON.stringify({songs}));await rename(correctionsPath+'.new',correctionsPath);
  });
  saving=work.catch(()=>{});return work;
 }
 async function songText(id){
  const {texts}=await heard(),mine=(await corrections()).songs[id];
  return {lines:mine?.lines??texts[id]??[],corrected:!!mine,heard:!!texts[id]};
 }
 const rootFolder=async()=>rootOverride||JSON.parse(await readFile(configPath,'utf8')).root;
 async function album(id){const found=(await library()).albums.find(a=>a.id===id);if(!found)throw missing('Album not found');return found;}
 async function sendFile(req,res,path,type){
  let details;try{details=await stat(path);}catch(error){console.error('Song file could not be read:',error.code);throw Object.assign(Error('The song files cannot be reached right now.'),{statusCode:503});}
  const range=parseRange(req.headers.range,details.size),headers={'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=3600','Accept-Ranges':'bytes'};
  if(range==='invalid'){res.writeHead(416,{...headers,'Content-Range':'bytes */'+details.size});return res.end();}
  const {start,end}=range??{start:0,end:details.size-1};
  res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1,...(range?{'Content-Range':`bytes ${start}-${end}/${details.size}`}:{})});
  if(req.method==='HEAD')return res.end();
  // The listener skipping to another song closes the connection; that is not a fault.
  try{await pipeline(createReadStream(path,{start,end}),res);}catch(error){if(error.code!=='ERR_STREAM_PREMATURE_CLOSE')console.error('Song stopped:',error.code??error.message);res.destroy();}
 }
 return {
  // What a classical piece is about: a short text for each article, and which article belongs to a piece.
  notes,
  // The poems that are sung: each poem's lines in German and English, and when a recording sings which line.
  poems,
  // The words of each song, by "album/number": a list of [second, line]. A corrected text replaces what the computer heard.
  async texts(){
   const {texts}=await heard(),{songs}=await corrections();
   return {texts:{...texts,...Object.fromEntries(Object.entries(songs).map(([id,{lines}])=>[id,lines]))},
    corrected:Object.fromEntries(Object.keys(songs).map(id=>[id,{heard:!!texts[id]}]))};
  },
  // Without lines the correction is dropped and the computer's own text returns.
  async correct(id,number,lines){
   if(!(await album(id)).tracks.some(t=>t.number===Number(number)))throw missing('Song not found');
   const key=id+'/'+Number(number);await saveCorrection(key,lines===null?null:readCorrection(lines));return songText(key);
  },
  async list(){
   return {albums:(await library()).albums.map(({folder,cover,tracks,...a})=>({...a,cover:cover?`${address}/${a.id}/cover`:null,
    tracks:tracks.map(({file,...t})=>({...t,...(isVideo(file)?{video:true}:{}),url:`${address}/${a.id}/${t.number}`}))}))};
  },
  async send(req,res,id,item){
   const found=await album(id),root=await rootFolder();
   if(item==='cover'){if(!found.cover)throw missing('No cover');return sendFile(req,res,albumPath(root,found.folder,found.cover),imageTypes[extname(found.cover).toLowerCase()]??'application/octet-stream');}
   const track=found.tracks.find(t=>t.number===Number(item));if(!track)throw missing('Song not found');
   return sendFile(req,res,albumPath(root,found.folder,track.file),mediaType(track.file)??'application/octet-stream');
  }
 };
}
