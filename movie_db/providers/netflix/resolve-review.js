import {readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {openDatabase,importMovies} from '../../core/database.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {provider} from './refresh.js';
import {indexNetflixPlots} from './index-plots.js';
const reasons={
 'movie:199928':'Martin Zandvliet/Jared Leto yakuza drama differs from French banking drama, short family-tradition film, banking documentary and Western candidates.',
 'movie:1099532':'2023 Greek breast-cancer poem/short differs from the Borowczyk animation collection described in the undated existing record.',
 'movie:1403835':'Six-minute Oriana Mejer spoken-word poem film differs from Mexican missing-daughter drama and Belgian family thriller.',
 'movie:1214484':'110-minute Swedish family/pole-dancing-competition drama differs from 17-minute Jerusalem romance short.',
 'movie:1318447':'Charlize Theron wilderness survival thriller differs from underground-bunker military science-fiction story.',
 'tv:68945':'Live-action Lee Kwang-soo comedy differs from animated webtoon adaptation; different cast and format.',
 'tv:92157':'2017 go90 anthology has episodes Ma, Snap and Guilt Trip; existing 2016 YouTube series has The Voice, Mirror Mirror and New Subscriber.',
 'tv:79126':'Netflix pizza-bomber true-crime documentary differs from broader Tim Friedlander-narrated crime series.',
 'tv:30072':'Jimmy Carr/Katherine Ryan comedy panel show differs from Robin Tunney district-attorney crime drama.',
 'tv:92829':'Taiwanese speculative-fiction anthology differs from American true-crime doomed-romance documentary.',
 'tv:18712':'Mexican missing-girl dramatisation differs from Northern Ireland search-and-rescue documentary.',
 'tv:92584':'Robot-city/human-child animation differs from four students moving into an apartment.',
 'tv:109369':'Portuguese KGB-spy historical thriller differs from French lawyer/missing-husband drama.',
 'tv:222839':'Netflix Ramit Sethi financial series differs from German-language NDR Fernsehen series; different network, country and episode dates.',
 'tv:232912':'2023 Osamu Mukai live-action adaptation differs from 2022 animated version with voice cast.',
 'tv:272103':'Malaysian Siddiq-family business drama differs from British Brett Gelman inheritance comedy.',
 'tv:243149':'Korean 77-influencer reality competition differs from Spanish-language Mariana Gomez scripted drama.',
 'tv:307478':'Korean surgeon/teacher date and conflicting memories drama differs from Dutch couples/house-fire mystery.'
};
const statusPath='data/netflix_refresh_status.json',status=JSON.parse(await readFile(statusPath,'utf8'));
if(status.running)throw Error('Netflix refresh still running');
const journalPath=join(status.folder,'journal.json'),journal=JSON.parse(await readFile(journalPath,'utf8'));
const evidence=JSON.parse(await readFile('output/netflix-review-evidence.json','utf8'));
const selected=evidence.filter(e=>reasons[e.id]);
if(selected.length!==18)throw Error('Unexpected reviewed evidence');
let db,lock;
const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
try{
 lock=await open('data/netflix.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,task:'review'}));
 db=openDatabase(resolve('data/movies.sqlite'));
 const backupPath=resolve('data/backups/before-netflix-review-'+Date.now()+'.sqlite');await backup(db,backupPath);
 const pending=selected.filter(e=>!db.prepare("SELECT id FROM provider_movies WHERE provider_id='netflix' AND provider_movie_id=?").get(e.id));
 const result=importMovies(db,provider,pending.map(e=>e.record),{preserveMovieMetadata:true});
 const listing=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='netflix' AND provider_movie_id=?");
 saveTmdb(db,selected.map(e=>{const row=e.record;return {movieId:listing.get(e.id).movie_id,status:'matched',sourceId:e.id,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence};}));
 for(const e of selected){const r=journal.results.find(r=>r.id===e.id);r.state='new-title-imported';r.movieId=listing.get(e.id).movie_id;r.resolution={reason:reasons[e.id],checkedAt:new Date().toISOString()};if(e.candidates.includes(r.movieId))throw Error('Distinct work incorrectly linked');}
 const remaining=journal.results.find(r=>r.id==='tv:313172');remaining.reviewReason='Existing Chumbak tv:313227 is an unidentifiable placeholder: no cast, creator, external IDs or usable synopsis; cannot safely determine duplicate versus separate series. Full incoming Netflix record retained for review.';
 await save(journalPath,journal);status.counts={};for(const r of journal.results)status.counts[r.state]=(status.counts[r.state]||0)+1;status.reviewedAt=new Date().toISOString();await save(statusPath,status);
 await save('output/netflix-review-resolution.json',{backupPath,result,verified:18,decisions:selected.map(e=>({id:e.id,title:e.title,movieId:listing.get(e.id).movie_id,reason:reasons[e.id]})),remaining:[{id:remaining.id,title:remaining.title,reason:remaining.reviewReason}]});
 const searchIndex=await indexNetflixPlots();
 console.log(JSON.stringify({result,verified:18,counts:status.counts,remaining:remaining.title,searchIndex}));
}finally{db?.close();if(lock){await lock.close();await unlink('data/netflix.lock');}}
