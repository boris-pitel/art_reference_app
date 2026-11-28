import {loadEnvFile} from 'node:process';
import {readFile,writeFile} from 'node:fs/promises';
import {createTmdb} from '../../enrichment/tmdb.js';
loadEnvFile('.env');
const evidence=JSON.parse(await readFile('output/prime-review-evidence.json','utf8'));
const ids=['movie:314821','movie:1820448','tv:341702','tv:248568','tv:340382','tv:342122','tv:131672'];
const client=createTmdb('data/prime-review-extra-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:40,intervalMs:400});
const results=[];
for(const source of ids){const entry=evidence.find(e=>e.source===source);for(const id of [source,...entry.candidates.flatMap(c=>c.ids.filter(i=>i.source==='tmdb').map(i=>i.external_id))]){
 const [type,key]=id.split(':');const response=await client.request('/'+type+'/'+key,{append_to_response:type==='tv'?'aggregate_credits,external_ids':'credits,external_ids',language:source==='tv:131672'?'fr-FR':'en-US'});
 const d=response.data;results.push({id,title:d.title||d.name,date:d.release_date||d.first_air_date,original:d.original_title||d.original_name,overview:d.overview,country:d.production_countries,imdb:d.external_ids?.imdb_id,creators:d.created_by,cast:(d.credits||d.aggregate_credits)?.cast?.slice(0,8).map(c=>c.name),runtime:d.runtime,seasons:d.number_of_seasons});
}}
await writeFile('output/prime-review-extra.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
