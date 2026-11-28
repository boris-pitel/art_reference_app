import {loadEnvFile} from 'node:process';
import {resolve} from 'node:path';
import {searchText} from '../public/catalogue.js';
import {createTmdb} from '../enrichment/tmdb.js';

// A general Writer/Screenplay/Story credit does not establish a literary source.
export const literaryRoles=new Set(['Novel','Book','Short Story','Theatre Play','Comic Book','Graphic Novel','Poem','Opera','Musical']);
export const authorKey=value=>searchText(String(value)).replace(/[^\p{L}\p{N}]/gu,'');
function matchingAuthors(db,key){
 const exact=db.prepare('SELECT id,name FROM literary_authors').all().filter(a=>authorKey(a.name)===key);
 return exact.length?exact.map(a=>a.id):db.prepare('SELECT DISTINCT author_id id FROM literary_author_names WHERE instr(name_key,?)>0').all(key).map(a=>a.id);
}
const bad=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
export function ensureLiteraryAuthors(db){
 db.exec(`CREATE TABLE IF NOT EXISTS literary_authors(id INTEGER PRIMARY KEY,name TEXT NOT NULL,checked_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS literary_author_names(author_id INTEGER NOT NULL REFERENCES literary_authors(id) ON DELETE CASCADE,name_key TEXT NOT NULL,PRIMARY KEY(author_id,name_key));
 CREATE INDEX IF NOT EXISTS literary_author_name ON literary_author_names(name_key,author_id);
 CREATE TABLE IF NOT EXISTS literary_source_credits(author_id INTEGER NOT NULL REFERENCES literary_authors(id) ON DELETE CASCADE,external_id TEXT NOT NULL,role TEXT NOT NULL,source_url TEXT NOT NULL,checked_at INTEGER NOT NULL,PRIMARY KEY(author_id,external_id,role));
 CREATE INDEX IF NOT EXISTS literary_source_external ON literary_source_credits(external_id,author_id);
 CREATE TABLE IF NOT EXISTS literary_source_overrides(author_id INTEGER NOT NULL REFERENCES literary_authors(id) ON DELETE CASCADE,external_id TEXT NOT NULL,role TEXT NOT NULL,source_url TEXT NOT NULL,checked_at INTEGER NOT NULL,PRIMARY KEY(author_id,external_id,role));
 CREATE VIEW IF NOT EXISTS literary_all_source_credits AS SELECT * FROM literary_source_credits UNION SELECT * FROM literary_source_overrides;
 CREATE TABLE IF NOT EXISTS literary_author_queries(query_key TEXT PRIMARY KEY,checked_at INTEGER NOT NULL);`);
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get())db.exec('CREATE INDEX IF NOT EXISTS movie_external_source_identity ON movie_external_ids(source,external_id,movie_id)');
}
export function literaryMovieIds(db,query){
 const key=authorKey(query);if(!key)return new Set();
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='literary_source_credits'").get()||!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get())return new Set();
 const authors=matchingAuthors(db,key);if(!authors.length)return new Set();
 return new Set(db.prepare(`SELECT DISTINCT e.movie_id FROM literary_all_source_credits c
 JOIN movie_external_ids e ON e.source='tmdb' AND e.external_id=c.external_id
 WHERE c.author_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(authors)).map(x=>x.movie_id));
}
export function literarySuggestions(db,query){
 const key=authorKey(query);if(!key)return [];
 return db.prepare('SELECT name FROM literary_authors WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name LIMIT 8').all(JSON.stringify(matchingAuthors(db,key))).map(x=>x.name);
}
export function literarySources(db,movieIds){
 if(!movieIds.length)return [];
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get())return [];
 return db.prepare(`SELECT DISTINCT a.name,c.role,c.source_url sourceUrl FROM movie_external_ids e
 JOIN literary_all_source_credits c ON c.external_id=e.external_id JOIN literary_authors a ON a.id=c.author_id
 WHERE e.source='tmdb' AND e.movie_id IN (SELECT value FROM json_each(?)) ORDER BY a.name,c.role`).all(JSON.stringify(movieIds));
}
export function createLiteraryAuthors(db,{dataPath,appRoot,request,now=Date.now,queryTtlMs=7*86400000}={}){
 ensureLiteraryAuthors(db);const pending=new Map();let active=0;
 async function lookup(query){
  let client;
  const call=async path=>request?request(path):client.request(path).then(x=>x.data);
  if(!request){try{loadEnvFile(resolve(appRoot,'.env'));}catch(error){if(error.code!=='ENOENT')throw error;}
   if(!process.env.TMDB_READ_ACCESS_TOKEN&&!process.env.TMDB_API_KEY)throw bad('Source-author lookup is not configured.',503);
   const deadline=AbortSignal.timeout(40000);
   client=createTmdb(resolve(dataPath,'literary-author-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:30,cacheTtlMs:queryTtlMs,fetcher:(url,options)=>fetch(url,{...options,signal:AbortSignal.any([options.signal,deadline].filter(Boolean))})});
  }
  const search=await (request?request('/search/person',{query}):client.request('/search/person',{query}).then(x=>x.data));
  if(!Array.isArray(search.results))throw Error('Missing author-search results');
  const people=search.results.filter(p=>Number.isSafeInteger(p.id)&&p.id>0&&typeof p.name==='string').sort((a,b)=>Number(b.known_for_department==='Writing')-Number(a.known_for_department==='Writing')).slice(0,8),authors=[];
  for(const person of people){
   const film=await call('/person/'+person.id+'/movie_credits'),tv=await call('/person/'+person.id+'/tv_credits');
   if(!Array.isArray(film.crew)||!Array.isArray(tv.crew))throw Error('Missing author credits');
   const credits=[...film.crew.map(c=>({...c,type:'movie'})),...tv.crew.map(c=>({...c,type:'tv'}))].filter(c=>Number.isSafeInteger(c.id)&&c.id>0&&literaryRoles.has(c.job));
   if(!credits.length)continue;
   const details=await call('/person/'+person.id);
   if(details.id!==person.id||!Array.isArray(details.also_known_as))throw Error('Missing author identity');
   authors.push({person,aliases:details.also_known_as,credits});
  }
  const at=now();db.exec('BEGIN IMMEDIATE');try{
   for(const {person,aliases,credits}of authors){
    db.prepare('INSERT INTO literary_authors VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,checked_at=excluded.checked_at').run(person.id,person.name,at);
    db.prepare('DELETE FROM literary_source_credits WHERE author_id=?').run(person.id);
    for(const alias of [person.name,...aliases,query]){const key=authorKey(alias);if(key)db.prepare('INSERT OR IGNORE INTO literary_author_names VALUES(?,?)').run(person.id,key);}
    for(const c of credits)db.prepare('INSERT OR IGNORE INTO literary_source_credits VALUES(?,?,?,?,?)').run(person.id,c.type+':'+c.id,c.job,'https://www.themoviedb.org/'+c.type+'/'+c.id+'/cast',at);
   }
   db.prepare('INSERT OR REPLACE INTO literary_author_queries VALUES(?,?)').run(authorKey(query),at);db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}return true;
 }
 return {
  async ensure(value){
   const query=String(value||'').trim(),key=authorKey(query);if(query.length>200)throw bad('Author name is too long.');if(key.length<3)return false;
   const cached=db.prepare('SELECT checked_at FROM literary_author_queries WHERE query_key=?').get(key);if(cached&&now()-cached.checked_at<queryTtlMs)return false;
   if(db.prepare('SELECT 1 FROM literary_authors a JOIN literary_author_names n ON n.author_id=a.id WHERE instr(n.name_key,?)>0 AND a.checked_at>? LIMIT 1').get(key,now()-queryTtlMs))return false;
   if(pending.has(key))return pending.get(key);if(active>=2)throw bad('Author lookup is busy. Please try again shortly.',503);
   active++;const work=lookup(query).catch(()=>{throw bad('Could not look up source authors. Please try again shortly.',503);}).finally(()=>{pending.delete(key);active--;});pending.set(key,work);return work;
  },
  suggestions(query){return literarySuggestions(db,query);},
  sources(ids){return literarySources(db,ids);}
 };
}
