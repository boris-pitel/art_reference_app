import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {dvdMetadata,matchDvdStreams,dvdConcat,createDvdPreparation} from '../playback/dvd.js';

function ifo({language='en',physical=5,widescreen=false,seconds=120,angles=false}={}){
 const b=Buffer.alloc(8192),table=2048,pgc=2064;b.write('DVDVIDEO-VTS');b.writeUInt32BE(1,0xcc);b.writeUInt16BE(1,table);b.writeUInt32BE(16,table+12);
 b[pgc+4]=Math.floor(seconds/3600);b[pgc+5]=Math.floor(seconds/60)%60;b[pgc+6]=seconds%60;
 // Tests use 120 seconds; encode the duration as DVD BCD.
 for(let i=4;i<7;i++){const n=b[pgc+i];b[pgc+i]=(Math.floor(n/10)<<4)|(n%10);}b[pgc+7]=0x40;
 b.writeUInt16BE(1,0x254);b[0x256]=1;b.write(language,0x258);b[0x200]=widescreen?12:0;
 b.writeUInt32BE((0x80000000|(physical<<(widescreen?16:24)))>>>0,pgc+0x1c);
 if(angles){b[pgc+3]=1;b.writeUInt16BE(0x100,pgc+0xe8);b[pgc+0x100]=0x10;}
 return b;
}
const actual=[{id:0x1bf,type:'Data'},{id:0x1e0,type:'Video'},{id:0x80,type:'Audio'},{id:0x25,type:'Subtitle'}];
const reported=actual.map((s,Index)=>({Index,Type:s.type,Codec:s.type==='Subtitle'?'DVDSUB':''}));

test('DVD languages follow physical stream controls, including widescreen, rather than subtitle-list positions',()=>{
 for(const widescreen of [false,true]){const metadata=dvdMetadata(ifo({widescreen}));assert.equal(metadata.languages.get(0x25),'en');assert.equal(metadata.programs[0].seconds,120);const streams=matchDvdStreams(actual,reported,metadata.languages);assert.equal(streams[3].language,'en');assert.equal(streams[3].id,0x25);}
 assert.equal(dvdMetadata(ifo({angles:true})).programs[0].angles,true);
 assert.throws(()=>dvdMetadata(Buffer.alloc(20)),/unreadable/);
 const malformed=ifo();malformed.writeUInt32BE(9000,0xcc);assert.throws(()=>dvdMetadata(malformed),/invalid/);
 assert.throws(()=>matchDvdStreams(actual.slice(1),reported,new Map()),/review/);
});

test('concat preparation quotes filenames and keeps stream IDs stable across all DVD parts',()=>{
 const text=dvdConcat(actual,[{path:"/media/movies/A director's film/VIDEO_TS/VTS_01_1.VOB",duration:60},{path:'/media/movies/Film/VIDEO_TS/VTS_01_2.VOB',duration:60}]);
 assert.match(text,/exact_stream_id 0x25/);assert.match(text,/director'\\''s/);assert.equal((text.match(/option analyzeduration/g)||[]).length,2);assert.equal((text.match(/duration 60\n/g)||[]).length,2);
 assert.throws(()=>dvdConcat(actual,[{path:'/media/film\nfile bad'}]),/invalid/);
});

async function fixture(t){const folder=await mkdtemp(join(tmpdir(),'frame-dvd-')),media=join(folder,'movies'),disc=join(media,'Director','Film','VIDEO_TS'),cache=join(folder,'cache'),state=join(folder,'state');await mkdir(disc,{recursive:true});await mkdir(cache);
 await writeFile(join(disc,'VIDEO_TS.IFO'),'DVD');await writeFile(join(disc,'VTS_01_0.IFO'),ifo());for(const part of [1,2])await writeFile(join(disc,`VTS_01_${part}.VOB`),'video');
 t.after(async()=>{assert.ok(resolve(folder).startsWith(resolve(tmpdir())));await rm(folder,{recursive:true,force:true});});
 const row={id:1,relative_path:'Director\\Film\\VIDEO_TS\\VIDEO_TS.IFO'},source={Id:'a'.repeat(32),Path:'/media/movies/Director/Film',MediaStreams:reported,RunTimeTicks:120e7};let calls=0;
 return {folder,media,disc,cache,state,row,source,get calls(){return calls;},probe:async()=>{calls++;return {seconds:60,streams:actual};}};
}

test('automatic DVD preparation includes every part, caches inspection, backs up the old manifest and never edits videos',async t=>{
 const f=await fixture(t),manager=createDvdPreparation({mediaRoot:f.media,jellyfinMediaRoot:'/media/movies',cacheRoot:f.cache,stateRoot:f.state,probe:f.probe});
 const target=join(f.cache,'a'.repeat(32)+'.concat');await writeFile(target,'old playback instructions');
 const plan=await manager.prepare(f.row,f.source);assert.equal(plan.labels[3],'English (DVD)');assert.equal(f.calls,2);
 const content=await readFile(target,'utf8');assert.match(content,/VTS_01_1.VOB/);assert.match(content,/VTS_01_2.VOB/);
 assert.ok((await readdir(f.state)).some(n=>n.endsWith('.concat')));
 await manager.prepare(f.row,f.source);assert.equal(f.calls,2);assert.equal(await readFile(target,'utf8'),content);
 const restarted=createDvdPreparation({mediaRoot:f.media,stateRoot:f.state,probe:f.probe});await restarted.prepare(f.row,f.source,{write:false});assert.equal(f.calls,2);
 assert.equal(await readFile(join(f.disc,'VTS_01_1.VOB'),'utf8'),'video');assert.equal(await readFile(join(f.disc,'VTS_01_2.VOB'),'utf8'),'video');
 await assert.rejects(manager.prepare(f.row,{...f.source,Path:'/media/movies/Another film'}),/different DVD/);
});

test('missing parts and ambiguous main titles do not overwrite a working playback manifest',async t=>{
 const f=await fixture(t),manager=createDvdPreparation({mediaRoot:f.media,cacheRoot:f.cache,stateRoot:f.state,probe:f.probe});const target=join(f.cache,'a'.repeat(32)+'.concat');await writeFile(target,'working');
 await rm(join(f.disc,'VTS_01_2.VOB'));await writeFile(join(f.disc,'VTS_01_3.VOB'),'video');
 await assert.rejects(manager.prepare(f.row,f.source),/missing/);assert.equal(await readFile(target,'utf8'),'working');
 await rm(join(f.disc,'VTS_01_3.VOB'));await writeFile(join(f.disc,'VTS_01_2.VOB'),'video');await writeFile(join(f.disc,'VTS_02_0.IFO'),ifo());await writeFile(join(f.disc,'VTS_02_1.VOB'),'video');
 manager.retry(f.row);
 await assert.rejects(manager.prepare(f.row,f.source),/unambiguously/);assert.equal(await readFile(target,'utf8'),'working');
});

test('failed inspections are shared during polling until the owner explicitly retries',async t=>{
 const f=await fixture(t);let calls=0;
 const manager=createDvdPreparation({mediaRoot:f.media,cacheRoot:f.cache,stateRoot:f.state,probe:async()=>{calls++;throw Error('probe unavailable');}});
 await assert.rejects(manager.prepare(f.row,f.source),/probe unavailable/);
 await assert.rejects(manager.prepare(f.row,f.source),/probe unavailable/);assert.equal(calls,1);
 assert.equal((await manager.status())[0].state,'needs-review');
 manager.retry(f.row);await assert.rejects(manager.prepare(f.row,f.source),/probe unavailable/);assert.equal(calls,2);
});
