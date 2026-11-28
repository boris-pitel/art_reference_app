import {loadEnvFile} from 'node:process';
import {DatabaseSync} from 'node:sqlite';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createTmdb} from '../../enrichment/tmdb.js';
import {providerCatalogue,parsePrime,provider} from './parse.js';
import {validate} from '../../core/validate.js';

// A bounded, read-only measurement. Absence from this sample never means removal.
try{loadEnvFile(resolve('.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const started=Date.now(),db=new DatabaseSync(resolve('data/movies.sqlite'),{readOnly:true});db.exec('PRAGMA busy_timeout=5000');
const client=createTmdb(resolve('data/prime-refresh-pilot-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:120,intervalMs:400,cacheTtlMs:0});
const report={state:'running',sample:true,readOnly:true,region:'US',scope:'100 popular dated movies with Amazon-related offers in TMDb/JustWatch; not exhaustive and not a new-to-Amazon feed',startedAt:new Date().toISOString(),films:[],errors:[]};
const target=resolve('output/prime-refresh-pilot.json');await mkdir(resolve('output'),{recursive:true});const save=async()=>{await writeFile(target+'.tmp',JSON.stringify({...report,elapsedSeconds:Math.round((Date.now()-started)/1000),requests:client.requests},null,2));await rename(target+'.tmp',target);};await save();
try{
 const providers=providerCatalogue([(await client.request('/watch/providers/movie',{watch_region:'US'})).data]);const selected=new Map();
 for(let page=1;page<=5;page++){const data=(await client.request('/discover/movie',{watch_region:'US',with_watch_providers:providers.map(p=>p.id).join('|'),with_watch_monetization_types:'flatrate|rent|buy',sort_by:'popularity.desc',include_adult:'false','primary_release_date.lte':new Date().toISOString().slice(0,10),page:String(page)})).data;if(!Array.isArray(data.results))throw Error('Invalid discovery response');for(const item of data.results)if(Number.isSafeInteger(item.id)&&item.id>0)selected.set(item.id,item);}
 const existing=db.prepare("select id,movie_id from provider_movies where provider_id='prime_video' and provider_movie_id=?"),identities=db.prepare("select distinct movie_id from movie_external_ids where source='tmdb' and external_id=?"),similar=db.prepare('select id from movies where lower(title)=lower(?) and year=? and content_type=\'film\''),offers=db.prepare('select country_code,access_type,external_provider_id from provider_access_options where listing_id=?');
 const signature=rows=>JSON.stringify(rows.map(r=>[r.countryCode||r.country_code,r.accessType||r.access_type,String(r.externalProviderId||r.external_provider_id)]).sort());
 for(const item of [...selected.values()].slice(0,100)){try{
 const snapshot=await client.request('/movie/'+item.id,{append_to_response:'credits,keywords,external_ids,watch/providers'}),row=parsePrime(snapshot.data,'movie',providers,snapshot.checkedAt);
 if(row.excluded){report.films.push({id:item.id,title:item.title,state:'no-current-qualifying-offer'});continue;}validate([row],provider);
 const listing=existing.get(row.providerMovieId),matches=identities.all(row.providerMovieId).map(r=>r.movie_id),possible=matches.length?[]:similar.all(row.title,row.year).map(r=>r.id);
 const state=listing?(signature(offers.all(listing.id))===signature(row.accessOptions)?'existing-unchanged':'existing-offers-changed'):matches.length?'new-amazon-listing-existing-film':possible.length?'needs-match-review':'new-title-candidate';
 report.films.push({id:item.id,title:row.title,year:row.year,director:row.director,state,movieIds:listing?[listing.movie_id]:matches,possibleMovieIds:possible,accessOptions:row.accessOptions,record:row});
 }catch(error){report.errors.push({id:item.id,title:item.title,error:error.code||error.message});}if((report.films.length+report.errors.length)%10===0)await save();}
 report.state=report.errors.length?'completed-with-errors':'complete';report.counts=Object.fromEntries([...new Set(report.films.map(f=>f.state))].map(s=>[s,report.films.filter(f=>f.state===s).length]));report.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify({state:report.state,checked:report.films.length,counts:report.counts,errors:report.errors.length,requests:client.requests,elapsedSeconds:Math.round((Date.now()-started)/1000)}));
}catch(error){report.state='failed';report.error=error.code||error.message;await save();throw error;}finally{db.close();}
