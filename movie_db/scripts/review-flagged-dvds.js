import {readFileSync,writeFileSync} from 'node:fs';
import {readdir,readFile} from 'node:fs/promises';
import {win32} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {dvdMetadata,createDvdProbe} from '../playback/dvd.js';
import {synologyRoot,synologyPath} from '../core/synology.js';
import {matchJellyfinFiles} from '../core/jellyfin.js';
const config=JSON.parse(readFileSync('data/playback.json','utf8')),audit=JSON.parse(readFileSync('output/dvd-preparation-audit.json','utf8')),probe=createDvdProbe(config.dvdPreparation.probePath),report={films:[]};
const get=async path=>{const r=await fetch(new URL(path,config.baseUrl),{headers:{Authorization:`MediaBrowser Client="Frame", Device="DVD review", DeviceId="frame-review", Version="1.0", Token="${config.token}"`},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Jellyfin '+r.status);return r.json();};
const items=(await get(`Items?userId=${config.userId}&Recursive=true&IncludeItemTypes=Movie&Fields=Path&Limit=1000`)).Items,db=new DatabaseSync('data/movies.sqlite',{readOnly:true});
for(const film of audit.films.filter(f=>f.state==='review')){const row=db.prepare('select f.*,m.title from synology_files f join movies m on m.id=f.movie_id where f.id=?').get(film.id),result={id:row.id,title:row.title,sets:[]};report.films.push(result);try{
 const links=matchJellyfinFiles([{id:row.id,relativePath:row.relative_path}],items,{baseUrl:config.baseUrl,serverId:'frame',mediaRoot:config.mediaRoot}),id=new URLSearchParams(new URL(links[0].url).hash.split('?')[1]).get('id'),source=(await get(`Users/${config.userId}/Items/${id}`)).MediaSources[0];result.source={Id:source.Id,Path:source.Path,RunTimeTicks:source.RunTimeTicks,MediaStreams:source.MediaStreams};
 const folder=win32.dirname(synologyPath(row.relative_path).path),names=await readdir(folder);
 for(const name of names.filter(n=>/^VTS_\d{2}_0\.IFO$/i.test(n))){const metadata=dvdMetadata(await readFile(win32.join(folder,name))),set=name.slice(4,6),entry={set,programs:metadata.programs.map(p=>({...p,languages:Object.fromEntries(p.languages)})),parts:[]};result.sets.push(entry);for(const part of names.filter(n=>new RegExp('^VTS_'+set+'_[1-9]\\.VOB$','i').test(n)).sort()){entry.parts.push({name:part,...await probe(win32.join(folder,part))});writeFileSync('output/flagged-dvd-review.json',JSON.stringify(report,null,2));}}
 console.log(row.title+': inspected '+result.sets.length+' title sets');
}catch(e){result.error=e.code||e.message;console.log(row.title+': '+result.error);}writeFileSync('output/flagged-dvd-review.json',JSON.stringify(report,null,2));}db.close();
