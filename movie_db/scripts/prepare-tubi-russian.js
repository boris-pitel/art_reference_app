import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {loadEnvFile} from 'node:process';
import {createTmdb} from '../enrichment/tmdb.js';
import {provider,parseTubi} from '../providers/tubi/parse.js';
import {validate} from '../core/validate.js';
loadEnvFile('.env');
const folder='data/tubi-russian-import';await mkdir(folder,{recursive:true});
const discovery=JSON.parse(await readFile('output/russian-film-hub/tubi-russian-discovery.json','utf8'));
const direct=JSON.parse(await readFile('output/russian-film-hub/tubi-pilot.json','utf8'));
const client=createTmdb(folder+'/metadata-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:1200,intervalMs:500,cacheTtlMs:86400000});
const snapshot={providerId:'tubi',region:'US',originalLanguage:'ru',scope:'Films with current US Tubi offers and Russian original language; subtitles not required',expectedTotal:discovery.rows.length,startedAt:new Date().toISOString(),records:[],excluded:[],errors:[],complete:false};
async function checkpoint(){await writeFile(folder+'/snapshot.json.tmp',JSON.stringify(snapshot));await rename(folder+'/snapshot.json.tmp',folder+'/snapshot.json');}
for(const film of discovery.rows){
 try{
 const response=await client.request('/movie/'+film.tmdbId,{append_to_response:'credits,keywords,external_ids,watch/providers,alternative_titles'});
 if(response.data.id!==film.tmdbId)throw Error('Movie identity differs from discovery');
 const url=direct.find(d=>d.tmdbId===film.tmdbId&&d.language==='Russian'&&d.status===200&&d.streamResourcesPresent)?.url;
 const row=parseTubi(response.data,response.checkedAt,{directUrl:url});
 if(row.excluded)snapshot.excluded.push({id:film.tmdbId,title:film.title,reason:row.reason});else snapshot.records.push(validate([row],provider)[0]);
 }catch(e){snapshot.errors.push({id:film.tmdbId,error:e.code||e.message});if(['AUTH','REQUEST_BUDGET'].includes(e.code)){await checkpoint();throw e;}}
 const done=snapshot.records.length+snapshot.excluded.length+snapshot.errors.length;
 if(done%25===0){await checkpoint();console.log(JSON.stringify({checked:done,total:snapshot.expectedTotal,records:snapshot.records.length,excluded:snapshot.excluded.length,errors:snapshot.errors.length}));}
}
snapshot.complete=!snapshot.errors.length&&snapshot.records.length+snapshot.excluded.length===snapshot.expectedTotal;snapshot.finishedAt=new Date().toISOString();await checkpoint();
console.log(JSON.stringify({complete:snapshot.complete,records:snapshot.records.length,excluded:snapshot.excluded.length,errors:snapshot.errors.length}));
