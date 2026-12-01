import {ensureSubjectSchema,saveTmdb} from '../enrichment/tmdb-store.js';
import {ensureRatingsSchema} from './ratings.js';
import {inspectTmdb} from '../enrichment/tmdb.js';
import {directorKey,directorNames} from '../public/catalogue.js';

// Only reviewed title/year/director matches may create a local-library catalogue entry.
export function importSynologyMetadata(db,expected,item,checkedAt){
 const series=expected.content_type==='series',type=series?'series':'film',credits=series?item.aggregate_credits:item.credits;
 const verified=inspectTmdb(expected,item);if(verified.status!=='matched')throw new Error(verified.reason);
 ensureSubjectSchema(db);ensureRatingsSchema(db);
 const identities=db.prepare("SELECT m.* FROM movies m JOIN movie_external_ids e ON e.movie_id=m.id WHERE e.source='tmdb' AND e.external_id=?").all(verified.sourceId);
 const normalize=s=>directorKey(s).replace(/[^\p{L}\p{N}]/gu,'');
 const aliases=[expected.title,...expected.alternateTitles||[],item.title,item.original_title,item.name,item.original_name].filter(Boolean).map(normalize);
 const directors=directorNames(expected.director).map(normalize);
 const candidates=identities.length?identities:db.prepare("SELECT * FROM movies WHERE year BETWEEN ? AND ? AND content_type=?").all(expected.year-1,expected.year+1,type).filter(m=>aliases.includes(normalize(m.title))&&directors.length&&directors.every(d=>directorNames(m.director).map(normalize).includes(d)));
 if(candidates.length>1){const ids=new Set(candidates.map(m=>m.id));const external=db.prepare("SELECT movie_id,external_id FROM movie_external_ids WHERE source='tmdb'").all().filter(r=>ids.has(r.movie_id));if(external.some(r=>r.external_id!==verified.sourceId)||external.length!==ids.size)throw new Error('Ambiguous catalogue identity; review before adding.');}
 let movieId=candidates.sort((a,b)=>a.id-b.id)[0]?.id,created=false;
 if(!movieId){
  const cast=(credits?.cast||[]).slice(0,20).map(p=>p.name).filter(Boolean).join('; ');
  const directors=(credits?.crew||[]).filter(p=>p.job==='Director'||p.jobs?.some(j=>j.job==='Director')).map(p=>p.name).join('; ');
  db.exec('BEGIN IMMEDIATE');try{
   movieId=Number(db.prepare(`INSERT INTO movies(title,year,director,country,cast_text,runtime_minutes,poster_url,description,duration_seconds,genres_json,spoken_languages_json,content_type,season_count,director_scope)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(expected.displayTitle||item.title||item.name||expected.alternateTitles?.[0]||expected.title,expected.catalogueYear??expected.year,directors,
    (item.production_countries||[]).map(c=>c.name).join(' / ')||'unknown',cast,series?null:item.runtime||null,item.poster_path?'https://image.tmdb.org/t/p/w780'+item.poster_path:null,
    item.overview||null,!series&&item.runtime?item.runtime*60:null,JSON.stringify((item.genres||[]).map(g=>g.name)),JSON.stringify((item.spoken_languages||[]).map(l=>l.english_name||l.name)),type,series?item.number_of_seasons||null:null,series?'series_episodes':'work').lastInsertRowid);
   db.prepare("INSERT INTO movie_external_ids(movie_id,source,external_id,evidence_json,checked_at) VALUES(?,'tmdb',?,?,?)").run(movieId,verified.sourceId,JSON.stringify(verified.evidence),checkedAt);
   db.exec('COMMIT');created=true;
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 saveTmdb(db,[{...verified,movieId,checkedAt}]);
 return {movieId,created,title:item.title||item.name,sourceId:verified.sourceId};
}
