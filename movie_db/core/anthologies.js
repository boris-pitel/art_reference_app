// Anthology (omnibus) films: one feature made of several short films or separate stories.
// Evidence comes from TMDB keywords already stored in movie_subjects, Wikidata's
// "anthology film" genre (matched by IMDb ID), and Frame's own genre, title and description clues.
import {movieGenres} from '../public/catalogue.js';

export const ANTHOLOGY_GENRE='Anthology';
// TMDB keyword ids: anthology, horror anthology, short compilation, multi-segment, episodic movie,
// erotic anthology, sci-fi anthology, anthologies, multi-film compilation.
export const tmdbAnthologyKeywords=new Map([[9706,'anthology'],[250593,'horror anthology'],[190200,'short compilation'],[235812,'multi-segment'],
 [250705,'episodic movie'],[337325,'erotic anthology'],[362620,'sci-fi anthology'],[369724,'anthologies'],[369787,'multi-film compilation']]);
const compilationKeywords=new Set([190200,369787]);
const SHORT_LIMIT=40;
const titleClue=/\bshort films?\b|\bshorts? (?:program(?:me)?|collection|compilation)\b|\banimated shorts\b|:\s*[^:]*\bshorts\b|\bshorts\b\s*\d{4}\b/i;
// "Anthology" alone also names albums and book series (The Beatles Anthology), so it must read as a film form.
const descriptionClue=/\b(?:an|this|horror|comedy|sci-fi|science fiction|fantasy|erotic|thriller|film|feature|cinematic) anthology\b|\banthology (?:film|movie|feature|of (?:\w+ ){0,2}(?:stories|tales|films|shorts|segments|vignettes|chapters|women|men))\b|\b(?:trio|triptych|quartet|quintet|trilogy) of (?:\w+ ){0,2}(?:tales|stories|vignettes|segments|shorts|short films)\b|\bomnibus (?:film|movie|feature)\b|\bportmanteau (?:film|movie|horror)\b|\bportmanteau\b|\bsegments? (?:directed|by)\b|\b(?:collection|compilation|programme|program|selection|series) of (?:\w+ ){0,3}short (?:films|stories|movies)\b|\b(?:three|four|five|six|seven|eight|nine|ten|\d+) (?:short )?(?:films|segments|episodes|stories|tales|vignettes) (?:by|from|directed)\b|\bshort films by\b|\bfeature(?:s)? (?:\w+ ){0,2}short films\b/i;

export function directorCount(director){return director?director.split(/\s*(?:,|;|&|\band\b)\s*/).map(name=>name.trim()).filter(name=>name&&!/^(?:various|ml\.|jr\.)$/i.test(name)).length:0;}
function minutes(movie){const seconds=Number(movie.duration_seconds),listed=Number(movie.runtime_minutes);return seconds>0?seconds/60:listed>0?listed:null;}

// Returns the list of reasons a title is an anthology, or [] when it is not.
export function anthologyReasons(movie,{keywordIds=[],wikidata=false}={}){
 if((movie.content_type??'film')==='series')return [];
 const length=minutes(movie),directors=directorCount(movie.director),reasons=[];
 const keywords=keywordIds.filter(id=>tmdbAnthologyKeywords.has(id));
 // A short tagged "anthology" is usually one segment of an anthology, not the anthology itself.
 const tooShort=length!=null&&length<SHORT_LIMIT;
 if(keywords.length&&(!tooShort||keywords.some(id=>compilationKeywords.has(id))))reasons.push('TMDB: '+keywords.map(id=>tmdbAnthologyKeywords.get(id)).join(', '));
 if(wikidata&&!tooShort)reasons.push('Wikidata: anthology film');
 if(tooShort)return reasons;
 if(movieGenres(movie).includes(ANTHOLOGY_GENRE))reasons.push('Provider genre: Anthology');
 const shortTagged=movieGenres(movie).some(genre=>/^shorts?$/i.test(genre));
 if(titleClue.test(movie.title||'')&&(directors>=3||shortTagged))reasons.push('Title names a collection of shorts');
 if(descriptionClue.test(movie.description||'')&&(length!=null||directors>=3))reasons.push('Description describes separate segments');
 return reasons;
}

export function ensureAnthologySchema(db){
 db.exec('CREATE TABLE IF NOT EXISTS movie_anthologies(movie_id INTEGER PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE,reasons_json TEXT NOT NULL,checked_at TEXT NOT NULL)');
}
export function readAnthologies(db,ids=null){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='movie_anthologies'").get())return new Map();
 const rows=ids?db.prepare('SELECT movie_id,reasons_json FROM movie_anthologies WHERE movie_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids)):db.prepare('SELECT movie_id,reasons_json FROM movie_anthologies').all();
 return new Map(rows.map(row=>[row.movie_id,JSON.parse(row.reasons_json)]));
}
// Adds the Anthology genre to a movie row so the Genre filter, cards and details show it.
export function withAnthologyGenre(movie){
 let genres=[];try{const parsed=JSON.parse(movie.genres_json||'[]');if(Array.isArray(parsed))genres=parsed;}catch{}
 if(!genres.some(genre=>typeof genre==='string'&&/^anthology$/i.test(genre.trim())))movie.genres_json=JSON.stringify([...genres,ANTHOLOGY_GENRE]);
 return movie;
}

const imdbPattern=/^tt\d{5,10}$/;
// IMDb IDs Frame already knows, per movie, from TMDB match evidence, plot sources and external IDs.
export function imdbIdsByMovie(db){
 const ids=new Map(),add=(movieId,imdb)=>{if(typeof imdb==='string'&&imdbPattern.test(imdb)){if(!ids.has(imdb))ids.set(imdb,new Set());ids.get(imdb).add(movieId);}};
 const has=name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
 if(has('movie_subjects'))for(const row of db.prepare("SELECT movie_id,json_extract(evidence_json,'$.imdbId') imdb FROM movie_subjects").all())add(row.movie_id,row.imdb);
 if(has('movie_plots'))for(const row of db.prepare('SELECT movie_id,imdb_id imdb FROM movie_plots WHERE imdb_id IS NOT NULL').all())add(row.movie_id,row.imdb);
 if(has('movie_external_ids'))for(const row of db.prepare("SELECT movie_id,external_id imdb FROM movie_external_ids WHERE source='imdb'").all())add(row.movie_id,row.imdb);
 return ids;
}

export const wikidataAnthologyQuery='SELECT DISTINCT ?imdb WHERE { { ?f wdt:P136 wd:Q336144 } UNION { ?f wdt:P31 wd:Q336144 } UNION { ?f wdt:P136/wdt:P279 wd:Q336144 } ?f wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb,"tt")) }';
export async function fetchWikidataAnthologies({fetcher=fetch}={}){
 const url=new URL('https://query.wikidata.org/sparql');url.searchParams.set('query',wikidataAnthologyQuery);
 const response=await fetcher(url,{headers:{Accept:'application/sparql-results+json','User-Agent':'FrameCatalogue/1.0 (personal film catalogue)'},signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error(`Wikidata returned ${response.status}`);
 const data=await response.json();
 return new Set(data.results.bindings.map(row=>row.imdb?.value).filter(value=>imdbPattern.test(value||'')));
}

// Classifies every film and replaces the stored anthology list. Returns counts per reason.
export function tagAnthologies(db,{wikidataImdb=new Set(),now=()=>new Date().toISOString()}={}){
 ensureAnthologySchema(db);
 const keywords=new Map();
 for(const row of db.prepare("SELECT movie_id,json_extract(k.value,'$.id') id FROM movie_subjects s, json_each(s.keywords_json) k WHERE s.source='tmdb'").all()){
  if(!tmdbAnthologyKeywords.has(row.id))continue;if(!keywords.has(row.movie_id))keywords.set(row.movie_id,[]);keywords.get(row.movie_id).push(row.id);
 }
 const wikidataMovies=new Set();for(const [imdb,movies] of imdbIdsByMovie(db))if(wikidataImdb.has(imdb))movies.forEach(id=>wikidataMovies.add(id));
 const found=[],stamp=now();
 for(const movie of db.prepare('SELECT id,title,director,description,genres_json,runtime_minutes,duration_seconds,content_type FROM movies').iterate()){
  const reasons=anthologyReasons(movie,{keywordIds:keywords.get(movie.id)||[],wikidata:wikidataMovies.has(movie.id)});
  if(reasons.length)found.push([movie.id,reasons]);
 }
 db.exec('BEGIN IMMEDIATE');
 try{db.exec('DELETE FROM movie_anthologies');const insert=db.prepare('INSERT INTO movie_anthologies(movie_id,reasons_json,checked_at) VALUES(?,?,?)');for(const [id,reasons] of found)insert.run(id,JSON.stringify(reasons),stamp);db.exec('COMMIT');}
 catch(error){db.exec('ROLLBACK');throw error;}
 const bySource={};for(const [,reasons] of found)for(const reason of reasons){const key=reason.split(':')[0];bySource[key]=(bySource[key]||0)+1;}
 return {total:found.length,bySource};
}
