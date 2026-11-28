import {readFileSync,writeFileSync} from 'node:fs';
import {realpath,readFile} from 'node:fs/promises';
import {createDvdPreparation} from '../playback/dvd.js';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const config=JSON.parse(readFileSync('data/playback.json','utf8')),out=[];
for(const [name,path] of [['movies','\\\\192.168.1.14\\family share\\movies'],['cache',config.dvdPreparation.cacheRoot],['probe',config.dvdPreparation.probePath]])try{await realpath(path);out.push({name,ok:true});}catch(e){out.push({name,ok:false,code:e.code});}
try{
 const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select f.id,f.movie_id,f.relative_path,m.title from synology_files f join movies m on m.id=f.movie_id where f.id=24').get();db.close();
 const r=await fetch(new URL('Items/e32aab58a64520deaa1a0e5eb026f123/PlaybackInfo',config.baseUrl),{method:'POST',headers:{'Content-Type':'application/json',Authorization:`MediaBrowser Client="Frame", Device="Frame playback", DeviceId="frame-diagnosis", Version="1.0", Token="${config.token}"`},body:JSON.stringify({UserId:config.userId,SubtitleStreamIndex:-1})});
 if(!r.ok)throw Object.assign(Error('upstream'),{code:'HTTP_'+r.status});const source=(await r.json()).MediaSources[0];
 const manager=createDvdPreparation({...config.dvdPreparation,jellyfinMediaRoot:config.mediaRoot,stateRoot:resolve('data/dvd-preparation')});await manager.prepare(row,source);out.push({name:'preparation',ok:true});
}catch(e){out.push({name:'preparation',ok:false,code:e.code,syscall:e.syscall,reason:e.code==='DVD_REVIEW'?e.message:undefined});}
writeFileSync('output/automatic-dvd-diagnosis.json',JSON.stringify(out));
