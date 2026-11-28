import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {normalize,words} from '../../isearch/core.js';
const quote=value=>'"'+value.replaceAll('"','""')+'"';
export function openStorySubjects(path){
 const cache=new DatabaseSync(path);cache.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE VIRTUAL TABLE IF NOT EXISTS story_subject_fts USING fts5(movie_id UNINDEXED,subjects,tokenize='unicode61 remove_diacritics 2');
 CREATE TABLE IF NOT EXISTS story_subject_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TEMP TABLE eligible_story_subjects(movie_id INTEGER PRIMARY KEY);`);
 let version;
 function sync(catalogue){
  if(!catalogue.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_subjects'").get())return false;
  const current=catalogue.prepare('PRAGMA data_version').get().data_version;if(current===version)return true;
  const rows=catalogue.prepare('SELECT movie_id,source,keywords_json FROM movie_subjects ORDER BY movie_id,source'),hash=createHash('sha256');
  for(const row of rows.iterate())hash.update(JSON.stringify([row.movie_id,row.source,row.keywords_json]));
  const signature=hash.digest('hex');
  if(cache.prepare("SELECT value FROM story_subject_meta WHERE key='source'").get()?.value!==signature){
   const insert=cache.prepare('INSERT INTO story_subject_fts(movie_id,subjects) VALUES (?,?)');cache.exec('BEGIN IMMEDIATE');
   try{cache.exec('DELETE FROM story_subject_fts');
    for(const row of rows.iterate())insert.run(row.movie_id,JSON.parse(row.keywords_json).map(item=>item.name).filter(Boolean).join('; '));
    cache.prepare("INSERT OR REPLACE INTO story_subject_meta VALUES ('source',?)").run(signature);cache.exec('COMMIT');
   }catch(error){cache.exec('ROLLBACK');throw error;}
  }
  version=current;return true;
 }
 return {related(catalogue,index,movies,labels){
  if(!labels.length||!movies.length||!sync(catalogue))return [];
  const terms=[...new Set(labels.flatMap(label=>[normalize(label),...words(label)]).filter(Boolean))].slice(0,80);
  if(!terms.length)return [];
  cache.exec('DELETE FROM eligible_story_subjects');cache.prepare('INSERT INTO eligible_story_subjects SELECT value FROM json_each(?)').run(JSON.stringify(movies.map(movie=>movie.id)));
  const matches=cache.prepare(`SELECT f.movie_id,bm25(story_subject_fts) AS weight FROM story_subject_fts f
   JOIN eligible_story_subjects e ON e.movie_id=f.movie_id WHERE story_subject_fts MATCH ? ORDER BY rank LIMIT 500`)
   .all('subjects:('+terms.map(quote).join(' OR ')+')');
  const scores=new Map();for(const match of matches)scores.set(match.movie_id,Math.max(scores.get(match.movie_id)||0,-match.weight));
  return index.prepare('SELECT movie_id,text,excerpt,embedding FROM documents WHERE movie_id IN (SELECT value FROM json_each(?)) AND part<3')
   .all(JSON.stringify([...scores.keys()])).map(doc=>({movieId:doc.movie_id,text:doc.text,excerpt:doc.excerpt,
    vector:new Float32Array(Uint8Array.from(doc.embedding).buffer),subjectCandidateScore:scores.get(doc.movie_id)}));
 },close(){cache.close();}};
}
