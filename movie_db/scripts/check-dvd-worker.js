import {readFileSync} from 'node:fs';
import {createDvdWorkerClient} from '../playback/dvd-worker.js';
import {DatabaseSync} from 'node:sqlite';
const config=JSON.parse(readFileSync('data/playback.json','utf8')),worker=createDvdWorkerClient(config.dvdPreparation),db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select f.id,f.movie_id,f.relative_path,m.title from synology_files f join movies m on m.id=f.movie_id where f.id=24').get();db.close();
const response=await fetch(new URL('Items/e32aab58a64520deaa1a0e5eb026f123/PlaybackInfo',config.baseUrl),{method:'POST',headers:{'Content-Type':'application/json',Authorization:`MediaBrowser Client="Frame", Device="Frame playback", DeviceId="frame-diagnosis", Version="1.0", Token="${config.token}"`},body:JSON.stringify({UserId:config.userId,SubtitleStreamIndex:-1})});
if(!response.ok)throw Error('Jellyfin unavailable');const source=(await response.json()).MediaSources[0],plan=await worker.prepare(row,source);console.log(JSON.stringify({english:plan.labels[8],parts:plan.parts.length,statuses:(await worker.status()).length}));
