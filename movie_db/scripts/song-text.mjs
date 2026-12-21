// Turns the songs in the library into text on this computer, one song at a time, with whisper.cpp.
//   node scripts/song-text.mjs               continues with every song that has no text yet
//   node scripts/song-text.mjs --only <album id>/<number>[,...] [--again]
//   node scripts/song-text.mjs --holes       listens again to long holes in the songs already done
//   node scripts/song-text.mjs --publish     rebuilds the list for Kino Lantern and sends it to the Mac
// It can be stopped at any time. What was heard is kept in data/song-text, one file per song.
import {execFile,spawn} from 'node:child_process';
import {closeSync,existsSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync,writeSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {dropLoops,fillGap,finalLines,findGaps,isInstrumental,readLines} from '../core/song-text.js';

const run=promisify(execFile),app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),data=join(app,'data');
const library=process.env.FRAME_SONGS_LIBRARY||'M:\\bards',heard=join(data,'song-text'),tools=join(data,'tools'),work=join(heard,'work');
const ffmpeg=join(tools,'dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),whisper=join(tools,'whisper/bin/Release/whisper-cli.exe'),model=join(tools,'whisper/large.bin');
const option=name=>{const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1]??'';};
const save=(path,value)=>{writeFileSync(path+'.new',JSON.stringify(value));renameSync(path+'.new',path);};
const {albums}=JSON.parse(readFileSync(join(data,'songs.json'),'utf8'));
mkdirSync(work,{recursive:true});

async function listen(source,prompt,{from=0,length,limit,context='64'}){
 const wav=join(work,'part.wav'),out=join(work,'part');rmSync(out+'.json',{force:true});
 await run(ffmpeg,['-v','error','-y',...(from?['-ss',String(from)]:[]),...(length?['-t',String(length)]:[]),'-i',source,'-map','0:a:0','-ar','16000','-ac','1',wav]);
 await run(whisper,['-m',model,'-l','ru',...(prompt?['--prompt',prompt,'--carry-initial-prompt']:[]),'-mc',context,'-ojf','-of',out,'-np','-f',wav],{timeout:Math.round(limit*1000),maxBuffer:1<<26});
 // A letter can be split between two pieces of the program's own detailed notes; the text itself is whole.
 return readLines(JSON.parse(readFileSync(out+'.json','utf8')),from);
}
// The program hears half a minute at a time, and gives up on all of it when it begins with a long introduction or
// applause. Long holes are heard once more in pieces of about 15 seconds, without the hint, loading the program once.
const longHole=20,edge=1;
async function fillHoles(source,lines,seconds){
 const pieces=findGaps(lines,seconds,longHole).flatMap(({from,to})=>{const count=Math.ceil((to-from)/15),size=(to-from)/count;return Array.from({length:count},(_,i)=>({from:from+i*size,to:from+(i+1)*size}));});
 if(!pieces.length)return lines;
 const args=[];
 for(const [i,piece] of pieces.entries()){
  piece.start=Math.max(0,piece.from-edge);piece.out=join(work,'piece'+i);rmSync(piece.out+'.json',{force:true});
  await run(ffmpeg,['-v','error','-y','-ss',String(piece.start),'-t',String(piece.to+edge-piece.start),'-i',source,'-map','0:a:0','-ar','16000','-ac','1',piece.out+'.wav']);
  args.push('-f',piece.out+'.wav','-of',piece.out);
 }
 try{await run(whisper,['-m',model,'-l','ru','-mc','0','-ojf','-np',...args],{timeout:60000+pieces.length*30000,maxBuffer:1<<26});}catch(error){if(!error.killed)throw error;}
 for(const piece of pieces)if(existsSync(piece.out+'.json')){
  const found=dropLoops(readLines(JSON.parse(readFileSync(piece.out+'.json','utf8')),piece.start)).filter(l=>(l.from+l.to)/2>=piece.from&&(l.from+l.to)/2<piece.to);
  lines=fillGap(lines,piece,found);
 }
 for(const {out} of pieces)for(const end of ['.wav','.json'])rmSync(out+end,{force:true});
 return lines;
}
async function transcribe(album,track){
 const source=join(library,album.folder,track.file),prompt=`Песня. ${album.performer}, «${track.title}».`,seconds=track.seconds;
 let lines=[];
 try{lines=dropLoops(await listen(source,prompt,{limit:60+seconds*1.5}));}catch(error){if(!error.killed)throw error;}
 if(lines.length)for(const gap of findGaps(lines,seconds).slice(0,6)){
  const length=gap.to-gap.from;
  try{lines=fillGap(lines,gap,dropLoops(await listen(source,prompt,{from:gap.from,length,limit:60+length*3})));}catch(error){if(!error.killed)throw error;}
 }
 lines=await fillHoles(source,lines,seconds);
 return {title:track.title,lines,gaps:findGaps(lines,seconds)};
}
async function publish(){
 const texts={};
 for(const name of readdirSync(heard).filter(n=>/^[0-9a-f]{12}-\d+\.json$/.test(n))){const lines=finalLines(JSON.parse(readFileSync(join(heard,name),'utf8')).lines);if(lines.length)texts[name.slice(0,-5).replace('-','/')]=lines;}
 save(join(data,'song-texts.json'),{texts});
 await new Promise((done,fail)=>{
  const ssh=spawn('ssh',['-i',join(data,'mac-trial/ssh/frame-mac'),'-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','cd FrameTrial-20261124/app/data && cat > song-texts.json.new && mv song-texts.json.new song-texts.json'],{stdio:['pipe','ignore','inherit']});
  ssh.on('error',fail).on('exit',code=>code?fail(Error('The Mac did not accept the texts.')):done());ssh.stdin.end(readFileSync(join(data,'song-texts.json')));
 });
 return Object.keys(texts).length;
}

if(process.argv.includes('--publish')){console.log('Published',await publish(),'texts');process.exit();}
// Two copies would fight over the graphics card. A lock left by a stopped run is ignored.
const lock=join(heard,'running.pid');
if(existsSync(lock)){let alive=true;try{process.kill(Number(readFileSync(lock,'utf8')),0);}catch{alive=false;}if(alive){console.error('Already running.');process.exit(1);}rmSync(lock);}
const handle=openSync(lock,'wx');writeSync(handle,String(process.pid));closeSync(handle);process.on('exit',()=>rmSync(lock,{force:true}));for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>process.exit(1));

const only=option('--only')?.split(','),again=process.argv.includes('--again'),holes=process.argv.includes('--holes');
const fileOf=id=>join(heard,id.replace('/','-')+'.json'),before=id=>JSON.parse(readFileSync(fileOf(id),'utf8'));
const all=albums.flatMap(album=>album.tracks.map(track=>({album,track,id:`${album.id}/${track.number}`})));
const todo=all.filter(({id,track})=>(!only||only.includes(id))&&!isInstrumental(track.title)&&(holes?existsSync(fileOf(id))&&findGaps(before(id).lines,track.seconds,longHole).length:again||!existsSync(fileOf(id))));
console.log(todo.length,'songs to do');let done=0,failed=0,lastPublished=Date.now();
for(const {album,track,id} of todo){
 const started=Date.now();
 try{let result;
  if(holes){const old=before(id),lines=await fillHoles(join(library,album.folder,track.file),old.lines,track.seconds);result={...old,lines,gaps:findGaps(lines,track.seconds)};console.log('  lines before:',old.lines.length);}
  else result=await transcribe(album,track);
  save(fileOf(id),result);done++;console.log(new Date().toLocaleTimeString(),id,track.title,`${track.seconds}s song, ${Math.round((Date.now()-started)/1000)}s work, ${result.lines.length} lines, ${result.gaps.length} gaps`);}
 catch(error){failed++;console.log('FAILED',id,track.title,error.message.slice(0,200));if(failed>=5&&!done)break;}
 if(!only&&Date.now()-lastPublished>30*60000){lastPublished=Date.now();try{console.log('Published',await publish());}catch(error){console.log('Not published yet:',error.message);}}
}
if(!only&&done)try{console.log('Published',await publish());}catch(error){console.log('Not published:',error.message);}
console.log('Finished:',done,'done,',failed,'failed');
