import {loadEnvFile} from 'node:process';
import {writeFile} from 'node:fs/promises';
import {createTmdb} from '../../enrichment/tmdb.js';
loadEnvFile('.env');
const client=createTmdb('data/prime-final-review-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:20,intervalMs:400,cacheTtlMs:0});
const results=[];
for(const id of [341702,932,248568,322265,342122,95350]){
 const value=await client.request('/tv/'+id,{append_to_response:'external_ids,aggregate_credits,keywords,alternative_titles,translations,season/1,season/2,watch/providers'});
 results.push(value);
 const d=value.data;console.log(JSON.stringify({id:d.id,name:d.name,original:d.original_name,date:d.first_air_date,status:d.status,languages:d.languages,origin:d.origin_country,networks:d.networks,production:d.production_companies,external:d.external_ids,seasons:d.seasons,episodes:[d['season/1'],d['season/2']].filter(Boolean).map(s=>({season:s.season_number,episodes:s.episodes?.slice(0,4).map(e=>({name:e.name,date:e.air_date,plot:e.overview}))})),translations:d.translations?.translations?.filter(t=>t.data?.overview).slice(0,3),alternatives:d.alternative_titles,us:d['watch/providers']?.results?.US}));
}
await writeFile('output/prime-final-three-evidence.json',JSON.stringify(results,null,2));
