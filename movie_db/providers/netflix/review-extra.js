import {loadEnvFile} from 'node:process';
import {writeFile} from 'node:fs/promises';
import {createTmdb} from '../../enrichment/tmdb.js';
loadEnvFile('.env');
const client=createTmdb('data/netflix-review-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:20,intervalMs:200,cacheTtlMs:0});
const records=[];
for(const id of [92157,242600,222839,236340,313172,313227]){
 const value=await client.request('/tv/'+id,{append_to_response:'aggregate_credits,external_ids,translations,season/1'});records.push(value);
 const d=value.data;console.log(JSON.stringify({id,name:d.name,original:d.original_name,first:d.first_air_date,overview:d.overview,countries:d.origin_country,networks:d.networks,external:d.external_ids,cast:d.aggregate_credits?.cast?.slice(0,8).map(c=>c.name),translations:d.translations?.translations?.filter(t=>t.data?.overview).slice(0,2),episodes:d['season/1']?.episodes?.slice(0,3).map(e=>({name:e.name,date:e.air_date,plot:e.overview}))}));
}
await writeFile('output/netflix-review-extra.json',JSON.stringify(records,null,2));
