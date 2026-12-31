// Turns the songs in the library into text on this computer, one song at a time, with whisper.cpp.
//   node scripts/song-text.mjs               continues with every song that has no text yet
//   node scripts/song-text.mjs --only <album id>/<number>[,...] [--again]
//   node scripts/song-text.mjs --first "<performer>[,...]"   does these performers' songs before the others
//   node scripts/song-text.mjs --holes       listens again to long holes in the songs already done
//   node scripts/song-text.mjs --openai [--spend <dollars>]   on the Mac: OpenAI listens instead of this computer
//   node scripts/song-text.mjs --lines       makes the lines of OpenAI's texts again from its saved answers, free of charge
//   node scripts/song-text.mjs --publish     rebuilds the list for Kino Lantern and sends it to the Mac
// On the Mac it uses the processor, reads the songs through the running site, and rests while somebody watches a film.
// It can be stopped at any time. What was heard is kept in data/song-text, one file per song.
import {execFile,spawn} from 'node:child_process';
import {closeSync,existsSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync,writeSync} from 'node:fs';
import {setPriority} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createHearing,linesOf} from '../core/openai-hearing.js';
import {dropLoops,fillGap,finalLines,findGaps,heardLines,isInstrumental,readLines} from '../core/song-text.js';

const run=promisify(execFile),app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),data=join(app,'data');
const library=process.env.FRAME_SONGS_LIBRARY||'M:\\bards',heard=join(data,'song-text'),mac=process.platform==='darwin',tools=mac?resolve(app,'..','whisper'):join(data,'tools'),work=join(heard,'work');
const ffmpeg=join(tools,'dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),whisper=mac?join(tools,'whisper-cli'):join(tools,'whisper/bin/Release/whisper-cli.exe'),model=mac?join(tools,'large.bin'):join(tools,'whisper/large.bin');
const option=name=>{const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1]??'';};
const save=(path,value)=>{writeFileSync(path+'.new',JSON.stringify(value));renameSync(path+'.new',path);};
const {albums}=JSON.parse(readFileSync(join(data,'songs.json'),'utf8'));
mkdirSync(work,{recursive:true});

// Both computers are laptops, and the work heats them. On the PC every listening waits until the graphics card has
// cooled down, and one that still gets too hot is stopped; that song stays for a later run.
const coolEnough=62,tooHot=86,wait=ms=>new Promise(r=>setTimeout(r,ms));
const ask=async(command,args)=>{try{return (await run(command,args,{timeout:10000,maxBuffer:1<<26})).stdout;}catch{return '';}};
const temperature=async()=>mac?Math.max(0,...[...(await ask('ioreg',['-r','-c','IOAccelerator','-l'])).matchAll(/"Temperature\(C\)"=(\d+)/g)].map(m=>Number(m[1])))
 :Number((await ask('nvidia-smi',['--query-gpu=temperature.gpu','--format=csv,noheader'])).trim())||0;
let hottest=0,rested=0;
// Why the Mac should rest now, or nothing. It slows its own processor when it is too hot, which shows here as a limit.
async function reasonToRest(resting){
 const now=await temperature(),limit=Number((await ask('pmset',['-g','therm'])).match(/CPU_Speed_Limit\s*=\s*(\d+)/)?.[1]??100);hottest=Math.max(hottest,now);
 if(limit<(resting?100:80)||now>=(resting?75:88))return 'heat';
 try{const {sessions=[]}=await(await fetch('http://127.0.0.1:4318/api/playback/history',{signal:AbortSignal.timeout(5000)})).json();if(sessions.some(x=>x.active))return 'film';}catch{}
 return null;
}
// FRAME_SONG_CORES: how many cores the Mac works with. Fewer keep it cooler and take longer.
const cores=Math.min(8,Math.max(1,Number(process.env.FRAME_SONG_CORES)||4));
async function hearOnMac(args,timeout){
 const child=spawn(whisper,['-ng','-t',String(cores),...args],{stdio:'ignore'});setPriority(child.pid,10);
 let ended=false;const end=new Promise((done,fail)=>child.on('error',fail).on('exit',(code,signal)=>{ended=true;code===0?done():fail(Object.assign(Error('whisper stopped: '+(signal??code)),{killed:signal==='SIGKILL'}));}));end.catch(()=>{});
 const leave=()=>child.kill('SIGKILL');process.on('exit',leave);
 // Resting time does not count towards the limit.
 let worked=0,resting=false;
 while(!ended){
  await Promise.race([end.catch(()=>{}),wait(5000)]);if(ended)break;
  const reason=await reasonToRest(resting);
  if(Boolean(reason)!==resting){resting=Boolean(reason);child.kill(resting?'SIGSTOP':'SIGCONT');if(resting)console.log('  resting:',reason);}
  if(resting)rested+=5;else if((worked+=5000)>timeout)child.kill('SIGKILL');
 }
 process.off('exit',leave);await end;
}
async function hear(args,timeout){
 if(mac)return hearOnMac(args,timeout*3*Math.max(1,4/cores));
 for(let i=0;i<60&&await temperature()>coolEnough;i++)await wait(5000);
 const stop=new AbortController();let working=true,hot=false,finish;const finished=new Promise(r=>finish=r);
 const watching=(async()=>{while(working){const now=await temperature();hottest=Math.max(hottest,now);if(now>=tooHot){hot=true;stop.abort();return;}await Promise.race([wait(3000),finished]);}})();
 try{await run(whisper,args,{timeout:Math.round(timeout),maxBuffer:1<<26,signal:stop.signal});}
 catch(error){if(hot)throw Error('Stopped, the graphics card reached '+tooHot+' degrees.');throw error;}
 finally{working=false;finish();await watching;}
}
// Cuts a stretch of a song into the plain sound the program needs.
let opened={};
async function open(source){
 if(opened.source!==source){
  // The Mac cannot read every FLAC file. A plain 16000 Hz copy made elsewhere is used when it lies in "sound".
  const ready=join(heard,'sound',source.split('/').slice(-2).join('-')+'.wav');
  let wav=ready;if(!existsSync(ready)){
  const reply=await fetch('http://127.0.0.1:4318'+source);if(!reply.ok)throw Error('The site did not give the song: '+reply.status);
  const file=join(work,'song');wav=join(work,'song.wav');writeFileSync(file,Buffer.from(await reply.arrayBuffer()));
  await run('afconvert',['-f','WAVE','-d','LEI16@16000','-c','1',file,wav]);}
  const all=readFileSync(wav),at=all.indexOf('data',12,'latin1');
  opened={source,sound:all.subarray(at+8,at+8+all.readUInt32LE(at+4))};
 }
 return opened.sound;
}
async function cut(source,out,from,length){
 if(!mac)return run(ffmpeg,['-v','error','-y',...(from?['-ss',String(from)]:[]),...(length?['-t',String(length)]:[]),'-i',source,'-map','0:a:0','-ar','16000','-ac','1',out]);
 const sound=await open(source),start=Math.round(from*16000)*2,part=sound.subarray(start,length?start+Math.round(length*16000)*2:undefined),head=Buffer.alloc(44);
 head.write('RIFF',0);head.writeUInt32LE(36+part.length,4);head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(16000,24);head.writeUInt32LE(32000,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write('data',36);head.writeUInt32LE(part.length,40);
 writeFileSync(out,Buffer.concat([head,part]));
}
const sourceOf=(album,track)=>mac?`/api/songs/${album.id}/${track.number}`:join(library,album.folder,track.file);

async function listen(source,prompt,{from=0,length,limit,context='64'}){
 const wav=join(work,'part.wav'),out=join(work,'part');rmSync(out+'.json',{force:true});
 await cut(source,wav,from,length);
 await hear(['-m',model,'-l','ru',...(prompt?['--prompt',prompt,'--carry-initial-prompt']:[]),'-mc',context,'-ojf','-of',out,'-np','-f',wav],limit*1000);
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
  await cut(source,piece.out+'.wav',piece.start,piece.to+edge-piece.start);
  args.push('-f',piece.out+'.wav','-of',piece.out);
 }
 try{await hear(['-m',model,'-l','ru','-mc','0','-ojf','-np',...args],60000+pieces.length*30000);}catch(error){if(!error.killed)throw error;}
 for(const piece of pieces)if(existsSync(piece.out+'.json')){
  const found=dropLoops(readLines(JSON.parse(readFileSync(piece.out+'.json','utf8')),piece.start)).filter(l=>(l.from+l.to)/2>=piece.from&&(l.from+l.to)/2<piece.to);
  lines=fillGap(lines,piece,found);
 }
 for(const {out} of pieces)for(const end of ['.wav','.json'])rmSync(out+end,{force:true});
 return lines;
}
async function transcribe(album,track){
 const source=sourceOf(album,track),prompt=`Песня. ${album.performer}, «${track.title}».`,seconds=track.seconds;
 let lines=[];
 try{lines=dropLoops(await listen(source,prompt,{limit:60+seconds*1.5}));}catch(error){if(!error.killed)throw error;}
 if(lines.length)for(const gap of findGaps(lines,seconds).slice(0,6)){
  const length=gap.to-gap.from;
  try{lines=fillGap(lines,gap,dropLoops(await listen(source,prompt,{from:gap.from,length,limit:60+length*3})));}catch(error){if(!error.killed)throw error;}
 }
 lines=await fillHoles(source,lines,seconds);
 return {title:track.title,lines,gaps:findGaps(lines,seconds)};
}
// OpenAI's program gives better words and leaves this computer cool, but each minute costs money: see --spend.
const hint=(album,track)=>`Песня. ${album.performer}, «${track.title}».`;
async function transcribeAway(album,track){
 const {lines,wholes,pieces}=await hearing.hear(await open(sourceOf(album,track)),hint(album,track));
 const kept=heardLines(lines);return {title:track.title,by:'gpt-transcribe',lines:kept,gaps:findGaps(kept,track.seconds),wholes,pieces};
}
async function publish(){
 const texts={};
 for(const name of readdirSync(heard).filter(n=>/^[0-9a-f]{12}-\d+\.json$/.test(n))){const lines=finalLines(JSON.parse(readFileSync(join(heard,name),'utf8')).lines);if(lines.length)texts[name.slice(0,-5).replace('-','/')]=lines;}
 save(join(data,'song-texts.json'),{texts});
 if(!mac)await new Promise((done,fail)=>{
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

const away=process.argv.includes('--openai'),spend=Number(option('--spend')??1);let hearing;
if(away){
 if(!mac)throw Error('--openai works on the Mac, where the key is.');
 hearing=createHearing({key:readFileSync(resolve(app,'..','.frame-openai.env'),'utf8').match(/^OPENAI_API_KEY=["']?([^"'\s]+)/m)[1]});
}
if(process.argv.includes('--lines')){
 let changed=0;
 for(const album of albums)for(const track of album.tracks){
  const path=join(heard,`${album.id}-${track.number}.json`);if(!existsSync(path))continue;const old=JSON.parse(readFileSync(path,'utf8'));if(!old.pieces)continue;
  const lines=heardLines(linesOf(old,hint(album,track)));if(JSON.stringify(lines)!==JSON.stringify(old.lines)){save(path,{...old,lines,gaps:findGaps(lines,track.seconds)});changed++;}
 }
 console.log('Lines made again:',changed);console.log('Published',await publish());process.exit();
}
const only=option('--only')?.split(','),again=process.argv.includes('--again'),holes=process.argv.includes('--holes');
const fileOf=id=>join(heard,id.replace('/','-')+'.json'),before=id=>JSON.parse(readFileSync(fileOf(id),'utf8'));
const all=albums.flatMap(album=>album.tracks.map(track=>({album,track,id:`${album.id}/${track.number}`})));
const todo=all.filter(({id,track})=>(!only||only.includes(id))&&!isInstrumental(track.title)&&(holes?existsSync(fileOf(id))&&findGaps(before(id).lines,track.seconds,longHole).length:again||!existsSync(fileOf(id))));
// The list is alphabetical; performers who should not wait for it are done first, in the order given.
const first=option('--first')?.split(',')??[],turn=({album})=>{const at=first.indexOf(album.performer);return at<0?first.length:at;};todo.sort((a,b)=>turn(a)-turn(b));
console.log(todo.length,'songs to do');let done=0,failed=0,trouble=0,lastPublished=Date.now();
for(const {album,track,id} of todo){
 if(away&&hearing.spent()>=spend){console.log('The allowed money is spent.');break;}
 const started=Date.now();hottest=rested=0;
 try{let result;
  if(holes){const old=before(id),lines=await fillHoles(sourceOf(album,track),old.lines,track.seconds);result={...old,lines,gaps:findGaps(lines,track.seconds)};console.log('  lines before:',old.lines.length);}
  else result=await(away?transcribeAway:transcribe)(album,track);
  save(fileOf(id),result);done++;console.log(new Date().toLocaleTimeString(),id,track.title,`${track.seconds}s song, ${Math.round((Date.now()-started)/1000)}s work, ${result.lines.length} lines, ${result.gaps.length} gaps, up to ${hottest} degrees${rested?`, rested ${rested}s`:''}`);}
 catch(error){if(!/afconvert/.test(error.message))trouble++;failed++;console.log('FAILED',id,track.title,error.message.slice(0,200));if(error.stop||trouble>=5&&!done)break;}
 if(!only&&Date.now()-lastPublished>30*60000){lastPublished=Date.now();try{console.log('Published',await publish());}catch(error){console.log('Not published yet:',error.message);}}
}
if(!only&&done)try{console.log('Published',await publish());}catch(error){console.log('Not published:',error.message);}
console.log('Finished:',done,'done,',failed,'failed',...(away?['cost $'+hearing.spent().toFixed(2)]:[]));
