import {ensurePlotSchema} from './omdb.js';
import {thinPlot} from './tmdb.js';
import {tmdbRatingSnapshot,saveTmdbRatings} from '../core/ratings.js';
export function ensureSubjectSchema(db){
 ensurePlotSchema(db);
 db.exec(`CREATE TABLE IF NOT EXISTS movie_subjects (
 movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,source TEXT NOT NULL,
 source_id TEXT NOT NULL,keywords_json TEXT NOT NULL,source_url TEXT NOT NULL,
 evidence_json TEXT NOT NULL,checked_at TEXT NOT NULL,PRIMARY KEY(movie_id,source))`);
}
export function readSubjects(db,movieId=null){
 if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movie_subjects'").get())return new Map();
 const grouped=new Map();for(const row of db.prepare('SELECT * FROM movie_subjects'+(movieId==null?'':' WHERE movie_id=?')+' ORDER BY source').all(...(movieId==null?[]:[movieId]))){
  const subjects=JSON.parse(row.keywords_json);grouped.set(row.movie_id,[...(grouped.get(row.movie_id)||[]),...subjects.map(s=>({...s,source:row.source,sourceUrl:row.source_url,checkedAt:row.checked_at}))]);
 }return grouped;
}
export function saveTmdb(db,results){
 let subjects=0,plots=0;const ratings=[];db.exec('BEGIN IMMEDIATE');try{
  ensureSubjectSchema(db);
  for(const item of results){if(item.status!=='matched')continue;
   if(!Number.isSafeInteger(item.movieId)||! /^(movie|tv):[1-9]\d*$/.test(item.sourceId)||!item.evidence?.method||item.sourceUrl!==`https://www.themoviedb.org/${item.sourceId.replace(':','/')}`||!Array.isArray(item.keywords)||item.keywords.some(k=>!Number.isSafeInteger(k.id)||k.id<1||typeof k.name!=='string'||!k.name.trim()))throw new Error('Invalid TMDb identity or subject evidence');
   const identity=db.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=? AND source='tmdb'").get(item.movieId);
   if(identity&&identity.external_id!==item.sourceId)throw new Error('Conflicting verified TMDb identity');
   db.prepare("INSERT OR IGNORE INTO movie_external_ids VALUES (?,'tmdb',?,?,?)").run(item.movieId,item.sourceId,JSON.stringify(item.evidence),item.checkedAt);
   subjects+=db.prepare(`INSERT INTO movie_subjects VALUES (?,'tmdb',?,?,?,?,?) ON CONFLICT(movie_id,source) DO UPDATE SET source_id=excluded.source_id,keywords_json=excluded.keywords_json,source_url=excluded.source_url,evidence_json=excluded.evidence_json,checked_at=excluded.checked_at`).run(item.movieId,item.sourceId,JSON.stringify(item.keywords),item.sourceUrl,JSON.stringify(item.evidence),item.checkedAt).changes;
   const stored=[db.prepare('SELECT description FROM movies WHERE id=?').get(item.movieId)?.description||'',...db.prepare('SELECT plot FROM movie_plots WHERE movie_id=?').all(item.movieId).map(r=>r.plot)].sort((a,b)=>b.length-a.length)[0];
   if(typeof item.plot==='string'&&thinPlot(stored)&&item.plot.length>stored.length){plots+=db.prepare(`INSERT INTO movie_plots VALUES (?,'tmdb',NULL,?,?,?,?) ON CONFLICT(movie_id,source) DO UPDATE SET plot=excluded.plot,source_url=excluded.source_url,checked_at=excluded.checked_at,evidence_json=excluded.evidence_json`).run(item.movieId,item.plot,item.sourceUrl,item.checkedAt,JSON.stringify(item.evidence)).changes;}
   if(item.rating){const [type,id]=item.sourceId.split(':'),rating=tmdbRatingSnapshot({id:Number(id),vote_average:item.rating.score===null?0:item.rating.score,vote_count:item.rating.votes},item.checkedAt,type);
    if(!rating||rating.score!==item.rating.score)throw new Error('Invalid TMDB rating');ratings.push(rating);}
  }if(ratings.length)saveTmdbRatings(db,ratings,{inTransaction:true});db.exec('COMMIT');return {subjects,plots};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
