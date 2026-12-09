import {directorNames,directorKey,directorIndex,searchText,directorWords,directorTermWords} from '../public/catalogue.js';
// Version 2 keys merge romanization variants (Andrey/Andrei); a lower stored version rebuilds the index once.
const DIRECTOR_KEY_VERSION=2;

// Raw provider credits remain in movies.director. SQL-only triggers also catch
// edits made by enrichment scripts using their own SQLite connections.
export function ensureDirectors(db){
 db.exec(`
 CREATE TABLE IF NOT EXISTS directors(id INTEGER PRIMARY KEY,name TEXT NOT NULL,name_key TEXT NOT NULL UNIQUE,movie_count INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS directors_name ON directors(name COLLATE NOCASE);
 CREATE TABLE IF NOT EXISTS movie_directors(movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,director_id INTEGER NOT NULL REFERENCES directors(id),credit_order INTEGER NOT NULL,PRIMARY KEY(movie_id,director_id));
 CREATE INDEX IF NOT EXISTS movie_directors_director ON movie_directors(director_id,movie_id);
 CREATE TABLE IF NOT EXISTS director_search_terms(term TEXT NOT NULL,director_id INTEGER NOT NULL REFERENCES directors(id),PRIMARY KEY(term,director_id));
 CREATE TABLE IF NOT EXISTS director_sync_queue(movie_id INTEGER PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS director_catalogue_state(id INTEGER PRIMARY KEY CHECK(id=1));
 CREATE TRIGGER IF NOT EXISTS director_movie_insert AFTER INSERT ON movies BEGIN INSERT OR IGNORE INTO director_sync_queue VALUES(NEW.id); END;
 CREATE TRIGGER IF NOT EXISTS director_movie_update AFTER UPDATE OF director ON movies WHEN OLD.director IS NOT NEW.director BEGIN INSERT OR IGNORE INTO director_sync_queue VALUES(NEW.id); END;
 CREATE TRIGGER IF NOT EXISTS director_movie_delete AFTER DELETE ON movies BEGIN DELETE FROM movie_directors WHERE movie_id=OLD.id;DELETE FROM director_sync_queue WHERE movie_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS director_link_insert AFTER INSERT ON movie_directors BEGIN UPDATE directors SET movie_count=movie_count+1 WHERE id=NEW.director_id; END;
 CREATE TRIGGER IF NOT EXISTS director_link_delete AFTER DELETE ON movie_directors BEGIN UPDATE directors SET movie_count=movie_count-1 WHERE id=OLD.director_id; END;
 `);
 db.exec('BEGIN IMMEDIATE');try{if(db.prepare('INSERT OR IGNORE INTO director_catalogue_state VALUES(1)').run().changes)db.exec('INSERT OR IGNORE INTO director_sync_queue SELECT id FROM movies');db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
 db.exec('CREATE TABLE IF NOT EXISTS director_key_state(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL)');
 if((db.prepare('SELECT version FROM director_key_state WHERE id=1').get()?.version??1)<DIRECTOR_KEY_VERSION){
  db.exec('BEGIN IMMEDIATE');
  try{
   db.exec('DELETE FROM director_search_terms;DELETE FROM movie_directors;DELETE FROM directors;INSERT OR IGNORE INTO director_sync_queue SELECT id FROM movies;');
   db.prepare('INSERT INTO director_key_state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version').run(DIRECTOR_KEY_VERSION);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
}

export function syncDirectors(db,{transaction=true}={}){
 if(!db.prepare('SELECT 1 FROM director_sync_queue LIMIT 1').get())return 0;
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  const rows=db.prepare('SELECT m.id,m.director FROM director_sync_queue q JOIN movies m ON m.id=q.movie_id ORDER BY m.id').all();
  const canonical=directorIndex(rows),add=db.prepare('INSERT INTO directors(name,name_key) VALUES(?,?) ON CONFLICT(name_key) DO NOTHING'),find=db.prepare('SELECT id,name FROM directors WHERE name_key=?');
  const remove=db.prepare('DELETE FROM movie_directors WHERE movie_id=?'),link=db.prepare('INSERT OR IGNORE INTO movie_directors VALUES(?,?,?)'),term=db.prepare('INSERT OR IGNORE INTO director_search_terms VALUES(?,?)');
  for(const row of rows){
   remove.run(row.id);
   for(const [position,raw] of directorNames(row.director).entries()){
    const key=directorKey(raw);if(!key)continue;const name=canonical.get(key)||raw;add.run(name,key);const person=find.get(key);link.run(row.id,person.id,position);
    for(const variant of new Set([raw,name,person.name])){
     // Both the spelling as written and its romanization-neutral form, so partial typing ("Andre") still matches.
     for(const words of [directorWords(variant),directorTermWords(variant)])for(let i=0;i<words.length;i++)term.run(words.slice(i).join(''),person.id);
    }
   }
  }
  db.exec('DELETE FROM director_sync_queue');
  if(transaction)db.exec('COMMIT');return rows.length;
 }catch(error){if(transaction)db.exec('ROLLBACK');throw error;}
}

export function directorSuggestions(db,query){
 const key=directorKey(query),rawKey=directorWords(query).join('');if(!key)return [];
 syncDirectors(db);
 const rows=db.prepare(`SELECT d.id,d.name,d.name_key,d.movie_count FROM directors d JOIN
  (SELECT DISTINCT director_id FROM director_search_terms WHERE (term>=? AND term<?) OR (term>=? AND term<?)) hits ON hits.director_id=d.id
  WHERE d.movie_count>0`).all(key,key+'\u{10ffff}',rawKey,rawKey+'\u{10ffff}');
 // Preserve substring matching as a fallback, but indexed name/surname prefixes
 // always come first. No movie rows or full catalogue snapshot are loaded.
 if(rows.length<8){const seen=new Set(rows.map(r=>r.id));for(const row of db.prepare('SELECT id,name,name_key,movie_count FROM directors WHERE movie_count>0 AND instr(name_key,?)>0 ORDER BY movie_count DESC,name LIMIT 16').all(key))if(!seen.has(row.id))rows.push(row);}
 const rank=row=>row.name_key===key?3:row.name_key.startsWith(key)?2:searchText(row.name).split(/[^\p{L}\p{N}]+/u).some(word=>directorKey(word).startsWith(key))?1:0;
 return rows.sort((a,b)=>rank(b)-rank(a)||b.movie_count-a.movie_count||a.name.localeCompare(b.name)).slice(0,8).map(r=>r.name);
}

export function directorMovieIds(db,query){
 syncDirectors(db);
 const person=db.prepare('SELECT id FROM directors WHERE name_key=? AND movie_count>0').get(directorKey(query));
 return person?new Set(db.prepare('SELECT movie_id FROM movie_directors WHERE director_id=?').all(person.id).map(r=>r.movie_id)):null;
}
