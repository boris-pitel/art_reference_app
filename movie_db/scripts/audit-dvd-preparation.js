import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createDvdPreparation,createDvdProbe} from '../playback/dvd.js';
import {matchJellyfinFiles} from '../core/jellyfin.js';
const c=JSON.parse(readFileSync('data/playback.json','utf8')),probe=JSON.parse(readFileSync('data/tools/dvd-probe/provenance.json','utf8'));
const get=async route=>{const r=await fetch(new URL(route,c.baseUrl),{headers:{Authorization:`MediaBrowser Client="Frame", Device="Frame playback", DeviceId="frame-playback", Version="1.0", Token="${c.token}"`},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Jellyfin HTTP '+r.status);return r.json();};
const items=[];for(let start=0;;start+=200){const page=await get(`Items?userId=${c.userId}&Recursive=true&IncludeItemTypes=Movie&Fields=Path&Limit=200&StartIndex=${start}`);items.push(...page.Items);if(start+page.Items.length>=page.TotalRecordCount||!page.Items.length)break;}
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),rows=db.prepare("select f.id,f.relative_path,m.title from synology_files f join movies m on m.id=f.movie_id where upper(f.relative_path) like '%VIDEO_TS.IFO'").all();
const manager=createDvdPreparation({probe:createDvdProbe(probe.executable),stateRoot:resolve('data/dvd-preparation')});
const report={startedAt:new Date().toISOString(),total:rows.length,films:[]};
const selectionOnly=process.argv.includes('--selection');
for(const row of rows){try{
 const links=matchJellyfinFiles([{id:row.id,relativePath:row.relative_path}],items,{baseUrl:c.baseUrl,serverId:'frame',mediaRoot:c.mediaRoot||'/media/movies'});
 if(links.length!==1)throw Error('DVD has no unique Jellyfin item');const id=new URLSearchParams(new URL(links[0].url).hash.split('?')[1]).get('id');const item=await get('Users/'+c.userId+'/Items/'+id),source=item.MediaSources?.[0];if(!source)throw Error('No DVD media source');
 if(selectionOnly){const plan=await manager.inspect(row,source,{metadataOnly:true});report.films.push({id:row.id,title:row.title,state:'selected',...plan});continue;}
 const plan=await manager.prepare(row,source,{write:false});report.films.push({id:row.id,title:row.title,state:'prepared',seconds:plan.seconds,reportedSeconds:source.RunTimeTicks/1e7,parts:plan.parts.length,labels:plan.labels,streams:plan.streams});
 console.log(row.title+': '+plan.parts.length+' parts; '+Object.values(plan.labels).join(', '));
}catch(error){report.films.push({id:row.id,title:row.title,state:'review',reason:error.message,details:error.details});console.log(row.title+': review — '+error.message,JSON.stringify(error.details||{}));}
 writeFileSync(selectionOnly?'output/dvd-selection-audit.json':'output/dvd-preparation-audit.json',JSON.stringify(report,null,2));}
writeFileSync(selectionOnly?'output/dvd-selection-audit.json':'output/dvd-preparation-audit.json',JSON.stringify(report,null,2));
db.close();console.log(JSON.stringify({prepared:report.films.filter(x=>x.state==='prepared').length,review:report.films.filter(x=>x.state==='review').length}));
