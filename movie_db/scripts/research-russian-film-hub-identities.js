import {readFile,writeFile} from 'node:fs/promises';
import {loadEnvFile} from 'node:process';
import {createTmdb} from '../enrichment/tmdb.js';
import {searchText} from '../public/catalogue.js';
try{loadEnvFile('.env');}catch{}
const root='output/russian-film-hub',report=JSON.parse(await readFile(root+'/comparison.json','utf8')),catalogue=JSON.parse(await readFile(root+'/frame-candidates.json','utf8'));
const client=createTmdb(root+'/tmdb-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:250,intervalMs:400});
const norm=x=>searchText(x||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]/gu,'').replace(/^the/,'');
const results=[];
for(const row of report.rows.filter(r=>r.state!=='title-year-director-match')){
 try{
  let found=(await client.request('/search/movie',{query:row.originalTitle||row.title,year:row.year})).data.results;
  if(!found?.length)found=(await client.request('/search/movie',{query:row.title})).data.results;
  const candidates=found.filter(c=>Math.abs(Number(c.release_date?.slice(0,4))-row.year)<=1&&[row.title,row.originalTitle].some(t=>t&&[c.title,c.original_title].some(n=>norm(t)===norm(n))));
  if(candidates.length!==1){results.push({...row,identityState:'needs-review',candidateIds:candidates.map(c=>c.id)});continue;}
  const candidate=candidates[0],details=(await client.request('/movie/'+candidate.id,{append_to_response:'credits,watch/providers'})).data;
  const directors=details.credits.crew.filter(c=>c.job==='Director').map(c=>c.name);
  const directorMatches=row.directors.length&&row.directors.some(d=>directors.some(v=>norm(d)===norm(v)||norm(d).endsWith(norm(v).slice(-7))));
  if(!directorMatches){results.push({...row,identityState:'director-review',tmdbId:candidate.id,tmdbDirectors:directors});continue;}
  const ext='movie:'+candidate.id,matches=catalogue.external.filter(e=>e.source==='tmdb'&&e.external_id===ext).map(e=>catalogue.movies.find(m=>m.id===e.movie_id));
  const offers=details['watch/providers']?.results?.US;
  results.push({...row,identityState:matches.length?'existing-by-identity':'missing-verified-identity',tmdbId:candidate.id,tmdbTitle:candidate.title,tmdbDirectors:directors,identityMatches:matches,usOffers:offers||null});
 }catch(e){results.push({...row,identityState:'metadata-error',error:e.message});}
 if(results.length%10===0)console.log(JSON.stringify({identitiesChecked:results.length}));
}
await writeFile(root+'/identities.json',JSON.stringify(results,null,2));
console.log(JSON.stringify({checked:results.length,counts:results.reduce((a,r)=>(a[r.identityState]=(a[r.identityState]||0)+1,a),{}),missing:results.filter(r=>r.identityState==='missing-verified-identity').map(r=>({title:r.title,original:r.originalTitle,tmdb:r.tmdbId,offers:r.usOffers}))}));
