import {directorNames,directorKey,directorIndex,searchText,directorWords,directorTermWords} from '../public/catalogue.js';
// Version 2 keys merge romanization variants (Andrey/Andrei); a lower stored version rebuilds the index once.
const DIRECTOR_KEY_VERSION=4;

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

// Some catalogues credit Тарковский Андрей, others Andrei Tarkovsky. A name typed in Russian finds both.
const russianLetters={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
export const romanizeRussian=value=>String(value??'').normalize('NFC').toLowerCase().replace(/[а-яё]/g,letter=>russianLetters[letter]);
// Directors credited in Latin letters; the words may come in either order.
function directorsNamedInRussian(db,query){
 if(!/[а-яё]/i.test(query??''))return [];
 const latin=romanizeRussian(query),plain=directorWords(latin),neutral=directorTermWords(latin);
 if(!plain.some(word=>word.length>=3))return [];
 syncDirectors(db);
 // Every word must begin one of the director's names, as spelled or in its romanization-neutral form.
 const starting=db.prepare('SELECT DISTINCT director_id id FROM director_search_terms WHERE (term>=? AND term<?) OR (term>=? AND term<?)');
 const matches=plain.map((word,index)=>new Set(starting.all(word,word+'\u{10ffff}',neutral[index],neutral[index]+'\u{10ffff}').map(row=>row.id)));
 const ids=[...matches[0]].filter(id=>matches.every(set=>set.has(id)));
 return db.prepare('SELECT id,name FROM directors WHERE movie_count>0 AND id IN (SELECT value FROM json_each(?)) ORDER BY movie_count DESC,name').all(JSON.stringify(ids));
}
export function russianDirectorMovieIds(db,query){
 const people=directorsNamedInRussian(db,query);
 return new Set(db.prepare('SELECT movie_id FROM movie_directors WHERE director_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(people.map(p=>p.id))).map(r=>r.movie_id));
}

// Counts single-letter slips (missing, extra, wrong or swapped neighbours); stops once the limit is passed.
function spellingDistance(a,b,limit){
 if(Math.abs(a.length-b.length)>limit)return limit+1;
 let before=[],previous=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const row=[i];let best=i;
  for(let j=1;j<=b.length;j++){
   let value=Math.min(previous[j]+1,row[j-1]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));
   if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])value=Math.min(value,before[j-2]+1);
   row.push(value);if(value<best)best=value;
  }
  if(best>limit)return limit+1;
  before=previous;previous=row;
 }
 return previous[b.length];
}

// Directors whose name or surname is a slip away from the query, such as Chkeidze for Chkheidze.
// Short names are left alone: one letter there is usually a different person.
function closestDirectors(db,key){
 if(key.length<6)return [];
 const limit=key.length<9?1:2,found=new Map();let best=limit;
 const terms=db.prepare(`SELECT t.term,d.id,d.name,d.movie_count FROM director_search_terms t JOIN directors d ON d.id=t.director_id
  WHERE t.term>=? AND t.term<? AND length(t.term) BETWEEN ? AND ? AND d.movie_count>0`).all(key[0],key[0]+'\u{10ffff}',key.length-limit,key.length+limit);
 for(const row of terms){
  const distance=spellingDistance(key,row.term,best);if(distance>best)continue;
  if(distance<best){best=distance;found.clear();}
  found.set(row.id,row);
 }
 return [...found.values()].sort((a,b)=>b.movie_count-a.movie_count||a.name.localeCompare(b.name)).slice(0,8);
}

// Only for a name that matches nobody as typed.
export function correctedDirectorMovieIds(db,query){
 if(matchingDirectors(db,query).length)return null;
 const people=closestDirectors(db,directorKey(query));if(!people.length)return null;
 return new Set(db.prepare('SELECT movie_id FROM movie_directors WHERE director_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(people.map(p=>p.id))).map(r=>r.movie_id));
}

export function directorSuggestions(db,query){
 const names=[...new Set([...matchingDirectors(db,query),...directorsNamedInRussian(db,query).map(row=>row.name)])].slice(0,8);
 return names.length?names:closestDirectors(db,directorKey(query)).map(row=>row.name);
}

function matchingDirectors(db,query){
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
