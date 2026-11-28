import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {openDatabase,importMovies} from '../../core/database.js';
import {provider} from './index.js';
const statusPath='data/mubi_refresh_status.json',status=JSON.parse(await readFile(statusPath,'utf8')),path=join(status.folder,'journal.json'),journal=JSON.parse(await readFile(path,'utf8'));
const decisions=[{id:'451548',movieId:8548,reason:'Same Stillz film and distinctive Medellin stolen-TV-camera plot; attach to oldest existing record, preserving metadata and upcoming status.'},{id:'26230',movieId:2300,reason:'Same Lee Chang-dong 2010 film, 139-minute runtime, elderly poetry student, memory loss and grandson plot; attach to oldest existing record.'}];
const db=openDatabase('data/movies.sqlite');
try{
 for(const d of decisions){const r=journal.results.find(r=>r.id===d.id);if(!r||!r.candidates.includes(d.movieId))throw Error('Unexpected review target');}
 const targets=new Map(decisions.map(d=>[d.id,d.movieId]));
 importMovies(db,provider,decisions.map(d=>journal.results.find(r=>r.id===d.id).record),{preserveMovieMetadata:true,resolveMovieId:r=>targets.get(r.providerMovieId)});
 for(const d of decisions){const actual=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='mubi' AND provider_movie_id=?").get(d.id);if(actual.movie_id!==d.movieId)throw Error('Link verification failed');const r=journal.results.find(r=>r.id===d.id);r.state='linked-existing-title';r.movieId=d.movieId;r.resolution=d.reason;}
}finally{db.close();}
const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
await save(path,journal);status.counts={};for(const r of journal.results)status.counts[r.state]=(status.counts[r.state]||0)+1;status.reviewedAt=new Date().toISOString();await save(statusPath,status);console.log(JSON.stringify(status));
