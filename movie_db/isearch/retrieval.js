import {DatabaseSync} from 'node:sqlite';
import {normalize,words,interpretQuery,MIN_SEMANTIC_SIMILARITY,MODEL_KEY} from './core.js';
import {synonymTitlePattern} from './synonyms.js';
import {readVectorSnapshot,writeVectorSnapshot} from './vector-snapshot.js';
import {queryPhrases} from './phrases.js';
import {quotedDialogue} from './dialogue.js';
import {uniqueWorks} from '../core/title-groups.js';

const FORMAT='compact-int8-fts-v1';
// The generation key a vector snapshot must carry for the compact cache described by meta.
export const vectorSnapshotKey=meta=>JSON.stringify([FORMAT,meta.model,meta.plotGeneration,meta.subtitleGeneration,meta.subtitleModel]);
export function quantize(vector){
 let max=0;for(const value of vector){if(!Number.isFinite(value))throw new Error('Invalid search vector');max=Math.max(max,Math.abs(value));}
 const scale=max?max/127:1,bytes=new Int8Array(vector.length);
 for(let i=0;i<vector.length;i++)bytes[i]=Math.round(vector[i]/scale);
 return {bytes,scale};
}
function top(heap,item,limit){
 if(heap.length===limit&&item.score<=heap[0].score)return;
 if(heap.length<limit){heap.push(item);let i=heap.length-1;while(i){const p=(i-1)>>1;if(heap[p].score<=heap[i].score)break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p;}}
 else{heap[0]=item;let i=0;for(;;){const a=i*2+1,b=a+1;if(a>=heap.length)break;const next=b<heap.length&&heap[b].score<heap[a].score?b:a;if(heap[i].score<=heap[next].score)break;[heap[i],heap[next]]=[heap[next],heap[i]];i=next;}}
}
const floats=blob=>new Float32Array(Uint8Array.from(blob).buffer);
const quote=value=>`"${value.replaceAll('"','""')}"`;

export function createRetrieval(cachePath,{semanticLimit=5000,lexicalLimit=1200,snapshotPath=cachePath===':memory:'?null:cachePath+'.vectors'}={}){
 const cache=new DatabaseSync(cachePath);cache.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;PRAGMA cache_size=-65536;PRAGMA temp_store=FILE;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS passages(id INTEGER PRIMARY KEY,source TEXT NOT NULL,source_rowid INTEGER NOT NULL,movie_id INTEGER NOT NULL,hash TEXT NOT NULL,vector BLOB NOT NULL,scale REAL NOT NULL,text TEXT NOT NULL,dialogue TEXT NOT NULL,UNIQUE(source,source_rowid));
 CREATE INDEX IF NOT EXISTS passages_movie ON passages(movie_id);
 CREATE VIRTUAL TABLE IF NOT EXISTS passage_fts USING fts5(text,dialogue,content='passages',content_rowid='id',tokenize='unicode61 remove_diacritics 2');
 CREATE TRIGGER IF NOT EXISTS passages_insert AFTER INSERT ON passages BEGIN INSERT INTO passage_fts(rowid,text,dialogue) VALUES(new.id,new.text,new.dialogue);END;
 CREATE TRIGGER IF NOT EXISTS passages_delete AFTER DELETE ON passages BEGIN INSERT INTO passage_fts(passage_fts,rowid,text,dialogue) VALUES('delete',old.id,old.text,old.dialogue);END;
 CREATE TRIGGER IF NOT EXISTS passages_update AFTER UPDATE ON passages BEGIN
 INSERT INTO passage_fts(passage_fts,rowid,text,dialogue) VALUES('delete',old.id,old.text,old.dialogue);
 INSERT INTO passage_fts(rowid,text,dialogue) VALUES(new.id,new.text,new.dialogue);END;
 CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS subtitle_df(term TEXT PRIMARY KEY,films INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS subtitle_terms(movie_id INTEGER NOT NULL,term TEXT NOT NULL,PRIMARY KEY(movie_id,term)) WITHOUT ROWID;
 CREATE VIRTUAL TABLE IF NOT EXISTS vocabulary USING fts5vocab(passage_fts,'instance');
 CREATE TEMP TABLE IF NOT EXISTS seen(id INTEGER PRIMARY KEY);
 CREATE TEMP TABLE IF NOT EXISTS changed_subtitle_movies(movie_id INTEGER PRIMARY KEY);
 CREATE VIRTUAL TABLE IF NOT EXISTS temp.changed_dialogue USING fts5(dialogue,detail=column,tokenize='unicode61 remove_diacritics 2');
 CREATE VIRTUAL TABLE IF NOT EXISTS temp.changed_vocabulary USING fts5vocab('temp','changed_dialogue','instance');
 CREATE TEMP TABLE IF NOT EXISTS eligible(movie_id INTEGER PRIMARY KEY);`);
 let vectors=null,loadedVersion,ids,movieIds,sourceRows,subtitles,scales,dimensions=0,maxMovieId=0,totalMovies=0,loadedKey,loadedFromSnapshot=false;
 const cacheVersion=cache.prepare('PRAGMA data_version');
 const titles=new Map(),getMeta=()=>Object.fromEntries(cache.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value]));
 const putMeta=cache.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)');
 let plotVectors=null,plotVectorKey;
 function loadPlotVectors(){
  cache.exec('BEGIN');try{
  const meta=getMeta(),key=JSON.stringify(['plots-only',FORMAT,meta.model,meta.plotGeneration]);
  if(plotVectors&&plotVectorKey===key)return plotVectors;
  const path=snapshotPath?snapshotPath+'.plots':null,snapshot=readVectorSnapshot(path,key);
  if(snapshot){plotVectors=snapshot;plotVectorKey=key;return snapshot;}
  const dimensions=cache.prepare("SELECT length(vector) dims FROM passages WHERE source='plot' LIMIT 1").get()?.dims||0;
  const count=cache.prepare("SELECT COUNT(*) n FROM passages WHERE source='plot'").get().n;
  const state={dimensions,vectors:new Int8Array(count*dimensions),ids:new Uint32Array(count),movieIds:new Uint32Array(count),sourceRows:new Float64Array(count),subtitles:new Uint8Array(count),scales:new Float64Array(count),maxMovieId:0,totalMovies:0};
  let i=0;const movies=new Set();
  for(const row of cache.prepare("SELECT id,movie_id,source_rowid,vector,scale FROM passages WHERE source='plot' ORDER BY id").iterate()){
   if(row.vector.byteLength!==dimensions||row.id>0xffffffff||row.movie_id>10000000)throw new Error('Inconsistent plot index');
   state.vectors.set(new Int8Array(row.vector.buffer,row.vector.byteOffset,row.vector.byteLength),i*dimensions);
   state.ids[i]=row.id;state.movieIds[i]=row.movie_id;state.sourceRows[i]=row.source_rowid;state.scales[i]=row.scale;
   state.maxMovieId=Math.max(state.maxMovieId,row.movie_id);movies.add(row.movie_id);i++;
  }
  state.totalMovies=movies.size;plotVectors=state;plotVectorKey=key;writeVectorSnapshot(path,key,state);return state;
  }finally{cache.exec('COMMIT');}
 }
 function syncSource(source,db){
  const table=source==='plot'?'documents':'subtitle_documents';
  cache.exec('DELETE FROM seen');
  const peek=cache.prepare('SELECT hash,movie_id FROM passages WHERE source=? AND source_rowid=?'),seen=cache.prepare('INSERT INTO seen VALUES (?)');
  const changed=cache.prepare('INSERT OR IGNORE INTO changed_subtitle_movies VALUES (?)');
  const get=db.prepare(`SELECT * FROM ${table} WHERE rowid=?`);
  const put=cache.prepare(`INSERT INTO passages(source,source_rowid,movie_id,hash,vector,scale,text,dialogue) VALUES(?,?,?,?,?,?,?,?)
   ON CONFLICT(source,source_rowid) DO UPDATE SET movie_id=excluded.movie_id,hash=excluded.hash,vector=excluded.vector,scale=excluded.scale,text=excluded.text,dialogue=excluded.dialogue`);
  for(const row of db.prepare(`SELECT rowid AS source_rowid,movie_id,hash FROM ${table}`).iterate()){
   seen.run(row.source_rowid);const previous=peek.get(source,row.source_rowid);if(previous?.hash===row.hash&&previous.movie_id===row.movie_id)continue;
   if(source==='subtitle'){changed.run(row.movie_id);if(previous)changed.run(previous.movie_id);}
   const doc=get.get(row.source_rowid),packed=quantize(floats(doc.embedding));
   put.run(source,row.source_rowid,row.movie_id,row.hash,Buffer.from(packed.bytes.buffer),packed.scale,normalize(doc.text),source==='subtitle'?normalize(doc.excerpt):'');
  }
  if(source==='subtitle')cache.exec("INSERT OR IGNORE INTO changed_subtitle_movies SELECT movie_id FROM passages WHERE source='subtitle' AND source_rowid NOT IN (SELECT id FROM seen)");
  cache.prepare('DELETE FROM passages WHERE source=? AND source_rowid NOT IN (SELECT id FROM seen)').run(source);
 }
 function syncSubtitleFrequencies(rebuild){
  // Tokenize just the changed films, using the same SQLite tokenizer as search.
  // Persistent film/term pairs preserve DISTINCT-film counts across overlapping passages.
  // CROSS JOIN keeps the small changed-film set outermost; SQLite otherwise scans every film.
  if(rebuild)cache.exec(`DELETE FROM subtitle_df;DELETE FROM subtitle_terms;
   INSERT OR IGNORE INTO changed_subtitle_movies SELECT movie_id FROM passages WHERE source='subtitle'`);
  cache.exec(`INSERT INTO subtitle_df(term,films)
   SELECT t.term,-count(*) FROM changed_subtitle_movies c CROSS JOIN subtitle_terms t USING(movie_id) GROUP BY t.term
   ON CONFLICT(term) DO UPDATE SET films=films+excluded.films;
   DELETE FROM subtitle_terms WHERE movie_id IN (SELECT movie_id FROM changed_subtitle_movies);
   DELETE FROM changed_dialogue;
   INSERT INTO changed_dialogue(rowid,dialogue) SELECT p.id,p.dialogue FROM changed_subtitle_movies c
    CROSS JOIN passages p USING(movie_id) WHERE p.source='subtitle';
   INSERT INTO subtitle_terms(movie_id,term) SELECT p.movie_id,v.term FROM changed_vocabulary v
    JOIN passages p ON p.id=v.doc GROUP BY p.movie_id,v.term;
   INSERT INTO subtitle_df(term,films)
    SELECT t.term,count(*) FROM changed_subtitle_movies c CROSS JOIN subtitle_terms t USING(movie_id) GROUP BY t.term
    ON CONFLICT(term) DO UPDATE SET films=films+excluded.films;
   DELETE FROM subtitle_df WHERE films<=0;
   DELETE FROM changed_dialogue;DELETE FROM changed_subtitle_movies;`);
  putMeta.run('subtitleStats','per-film-v1');
 }
 function sync(db,metadata){
  const previous=getMeta(),reset=previous.format!==FORMAT||previous.model!==MODEL_KEY;
  const plotChanged=reset||previous.plotGeneration!==(metadata.builtAt||'');
  const subtitleChanged=reset||previous.subtitleGeneration!==(metadata.subtitlesBuiltAt||'')||previous.subtitleModel!==(metadata.subtitleModel||'');
  const rebuildStats=reset||previous.subtitleStats!=='per-film-v1'||previous.subtitleStatsGeneration!==previous.subtitleGeneration||previous.subtitleStatsModel!==previous.subtitleModel;
  if(!plotChanged&&!subtitleChanged&&!rebuildStats)return false;
  cache.exec('BEGIN IMMEDIATE');
  try{
   cache.exec('DELETE FROM changed_subtitle_movies');
   if(reset){cache.exec('DELETE FROM passages;DELETE FROM metadata;DELETE FROM subtitle_df;DELETE FROM subtitle_terms');}
   if(plotChanged)syncSource('plot',db);
   if(subtitleChanged){
    if(metadata.subtitleModel===MODEL_KEY&&db.prepare("SELECT name FROM sqlite_master WHERE name='subtitle_documents'").get())syncSource('subtitle',db);
    else cache.exec("INSERT OR IGNORE INTO changed_subtitle_movies SELECT movie_id FROM passages WHERE source='subtitle';DELETE FROM passages WHERE source='subtitle'");
   }
   if(subtitleChanged||rebuildStats){
    syncSubtitleFrequencies(rebuildStats);
    putMeta.run('subtitleStatsGeneration',metadata.subtitlesBuiltAt||'');
    putMeta.run('subtitleStatsModel',metadata.subtitleModel||'');
    putMeta.run('subtitleFilms',String(cache.prepare("SELECT count(DISTINCT movie_id) n FROM passages WHERE source='subtitle'").get().n));
   }
   for(const [key,value] of Object.entries({format:FORMAT,model:MODEL_KEY,plotGeneration:metadata.builtAt||'',subtitleGeneration:metadata.subtitlesBuiltAt||'',subtitleModel:metadata.subtitleModel||''}))putMeta.run(key,value);
   cache.exec('COMMIT');vectors=null;if(plotChanged)titles.clear();return true;
  }catch(error){cache.exec('ROLLBACK');throw error;}
 }
 function syncPlots(db,metadata){
  const previous=getMeta();
  if(previous.format!==FORMAT||previous.model!==MODEL_KEY)throw new Error('Search candidate index needs preparation.');
  if(previous.plotGeneration===(metadata.builtAt||''))return false;
  cache.exec('BEGIN IMMEDIATE');
  try{syncSource('plot',db);putMeta.run('plotGeneration',metadata.builtAt||'');cache.exec('COMMIT');vectors=null;titles.clear();return true;}
  catch(error){cache.exec('ROLLBACK');throw error;}
 }
 function load(){
  // The cache builder can commit through another connection while Frame is running.
  const version=cacheVersion.get().data_version;
  if(vectors&&version===loadedVersion)return;
  cache.exec('BEGIN');
  try{
   const meta=getMeta(),key=vectorSnapshotKey(meta);
   if(vectors&&key===loadedKey){cache.exec('COMMIT');loadedVersion=version;return;}
   const snapshot=readVectorSnapshot(snapshotPath,key);
   if(snapshot){
    ({vectors,ids,movieIds,sourceRows,subtitles,scales,dimensions,maxMovieId,totalMovies}=snapshot);
    cache.exec('COMMIT');loadedVersion=version;loadedKey=key;loadedFromSnapshot=true;return;
   }
   const first=cache.prepare('SELECT length(vector) dims FROM passages LIMIT 1').get(),count=cache.prepare('SELECT count(*) n FROM passages').get().n;
   dimensions=first?.dims||0;vectors=new Int8Array(count*dimensions);ids=new Uint32Array(count);movieIds=new Uint32Array(count);scales=new Float64Array(count);maxMovieId=0;
   sourceRows=new Float64Array(count);subtitles=new Uint8Array(count);
   let i=0;const movies=new Set();
   for(const row of cache.prepare('SELECT id,movie_id,source,source_rowid,vector,scale FROM passages ORDER BY id').iterate()){
    if(row.vector.byteLength!==dimensions||row.id>0xffffffff||row.movie_id>10000000)throw new Error('Inconsistent compact search index');
    vectors.set(new Int8Array(row.vector.buffer,row.vector.byteOffset,row.vector.byteLength),i*dimensions);ids[i]=row.id;movieIds[i]=row.movie_id;scales[i]=row.scale;maxMovieId=Math.max(maxMovieId,row.movie_id);movies.add(row.movie_id);
    sourceRows[i]=row.source_rowid;subtitles[i]=Number(row.source==='subtitle');i++;
   }
   totalMovies=movies.size;
   cache.exec('COMMIT');
   loadedVersion=version;loadedKey=key;loadedFromSnapshot=false;
   writeVectorSnapshot(snapshotPath,key,{vectors,ids,movieIds,sourceRows,subtitles,scales,dimensions,maxMovieId,totalMovies});
  }catch(error){
   vectors=null;
   cache.exec('ROLLBACK');
   throw error;
  }
 }
 function select(db,query,vector,movies){
  const started=performance.now();
  load();if(dimensions&&vector.length!==dimensions)throw new Error('Query and index vector dimensions differ');
  const interpreted=interpretQuery(query,movies),q=quantize(vector),allowed=new Uint8Array(maxMovieId+1),preferred=new Float32Array(maxMovieId+1);
  const normalizedQuery=normalize(query),titlePattern=synonymTitlePattern(query),countryCache=new Map();
  const dialogueQuotes=quotedDialogue(query);
  const preferredCountries=new Set(interpreted.countries.map(normalize));
  for(const movie of movies){
   if(movie.id>maxMovieId)continue;allowed[movie.id]=1;
   if(preferredCountries.size){let match=countryCache.get(movie.country);if(match===undefined){match=String(movie.country||'').split(/\s*(?:\/|,)\s*/).some(country=>preferredCountries.has(normalize(country)));countryCache.set(movie.country,match);}if(match)preferred[movie.id]=0.12;}
  }
  const setupDone=performance.now();
  const best=new Float32Array(maxMovieId+1),bestIndex=new Int32Array(maxMovieId+1);best.fill(-Infinity);bestIndex.fill(-1);let smallScope=[];
  for(let i=0;i<ids.length&&!dialogueQuotes.length;i++){
   const movie=movieIds[i];if(!allowed[movie])continue;
   if(smallScope){smallScope.push(ids[i]);if(smallScope.length>semanticLimit)smallScope=null;}
   let score=0,offset=i*dimensions;for(let d=0;d<dimensions;d++)score+=vectors[offset+d]*q.bytes[d];score*=scales[i]*q.scale;
   if(score>best[movie]){best[movie]=score;bestIndex[movie]=i;}
  }
  if(dialogueQuotes.length)smallScope=null;
  const heap=[],selected=new Set(),exactTitleMovies=new Set();
  const vectorDone=performance.now();
  for(const movie of movies){
   const i=bestIndex[movie.id];if(i===undefined||i<0)continue;
   top(heap,{id:ids[i],score:best[movie.id]+preferred[movie.id]},semanticLimit);
   let title=titles.get(movie.title);if(title===undefined){title=normalize(movie.title);titles.set(movie.title,title);}
   if(title===normalizedQuery)exactTitleMovies.add(movie.id);
   if(title===normalizedQuery||titlePattern.test(title))selected.add(ids[i]);
  }
  for(const candidate of heap)selected.add(candidate.id);
  if(smallScope)for(const id of smallScope)selected.add(id);
  const chosen=performance.now();
  const restrict=movies.length<totalMovies*0.9;
  if(restrict&&!smallScope){cache.exec('DELETE FROM eligible;BEGIN');try{const insert=cache.prepare('INSERT OR IGNORE INTO eligible VALUES (?)');for(const movie of movies)insert.run(movie.id);cache.exec('COMMIT');}catch(error){cache.exec('ROLLBACK');throw error;}}
  const lexical=expression=>{
   if(!expression)return;
   // Let FTS5 deliver its best matches before looking up movie IDs. Restrictions
   // must stay inside the limit so unrelated films cannot crowd out eligible ones.
   const sql=restrict?
    `SELECT passage_fts.rowid AS id,p.movie_id FROM passage_fts JOIN passages p ON p.id=passage_fts.rowid JOIN eligible e ON e.movie_id=p.movie_id WHERE passage_fts MATCH ? ORDER BY rank LIMIT ?`:
    `SELECT p.id,p.movie_id FROM (SELECT rowid AS id FROM passage_fts WHERE passage_fts MATCH ? ORDER BY rank LIMIT ?) matches JOIN passages p ON p.id=matches.id`;
   const rows=cache.prepare(sql).all(expression,lexicalLimit);
   for(const row of rows)if(allowed[row.movie_id])selected.add(row.id);
  };
  for(const fragment of dialogueQuotes){
   lexical('dialogue : '+quote(normalize(fragment)));
   // A few rare words can retrieve a remembered line with small wording
   // changes, without ranking millions of common-word FTS postings.
   const count=cache.prepare('SELECT films FROM subtitle_df WHERE term=?');
   const tokens=new Set(normalize(fragment).split(' '));
   const anchors=interpreted.terms.filter(term=>tokens.has(term))
    .map(term=>({term,count:count.get(term)?.films||0})).filter(row=>row.count>0)
    .sort((a,b)=>a.count-b.count).slice(0,2).map(row=>quote(row.term));
   if(anchors.length===2)lexical('dialogue : ('+anchors.join(' AND ')+')');
  }
  if(!dialogueQuotes.length&&!smallScope)lexical(interpreted.terms.slice(0,48).map(quote).join(' OR '));
  const phrases=[];
  for(const phrase of (dialogueQuotes.length?[]:queryPhrases(query)).filter(phrase=>phrase.split(' ').length>=3).slice(0,4)){
   // LIMIT without a ranking sort bounds common-phrase work. Only phrases with
   // at most 128 postings qualify; their complete hit set is then available.
   const hits=cache.prepare(`SELECT p.id,p.movie_id FROM
    (SELECT rowid FROM passage_fts WHERE passage_fts MATCH ? LIMIT 129) f
    JOIN passages p ON p.id=f.rowid`).all(quote(phrase));
   if(!hits.length||hits.length>128)continue;
   phrases.push(phrase);
   for(const row of hits)if(allowed[row.movie_id])selected.add(row.id);
  }
  const tokens=normalizedQuery.split(' ').filter(Boolean);
  if(!dialogueQuotes.length&&!smallScope&&tokens.length>=3&&interpreted.terms.length>=3){lexical('dialogue : ('+tokens.slice(0,-1).slice(0,48).map((word,i)=>quote(`${word} ${tokens[i+1]}`)).join(' OR ')+')');}
  const lexicalDone=performance.now();
  const plotRows=[],subtitleRows=[],plotCandidates=[],subtitleMovies=new Set();
  for(let i=0;i<ids.length;i++){
   if(!selected.has(ids[i]))continue;
   if(subtitles[i]){
    subtitleRows.push(sourceRows[i]);
    subtitleMovies.add(movieIds[i]);
   }else plotCandidates.push(i);
  }
  let queryMagnitude=0;
  for(const value of vector)queryMagnitude+=Math.abs(value);
  for(const i of plotCandidates){
   // Keep the original plot-versus-dialogue comparison for mixed-source films.
   if(!exactTitleMovies.has(movieIds[i])&&!subtitleMovies.has(movieIds[i])){
    // With the original query vector, rounding each passage component to int8
    // changes the dot product by at most half a quantization step times the query's L1 norm.
    const offset=i*dimensions;
    let compactDot=0;
    for(let d=0;d<dimensions;d++)compactDot+=vectors[offset+d]*vector[d];
    const upperBound=(compactDot+queryMagnitude/2)*scales[i]+1e-9;
    if(upperBound<MIN_SEMANTIC_SIMILARITY)continue;
   }
   plotRows.push(sourceRows[i]);
  }
  // A subtitle mention can shortlist a film, but its plot may explain the
  // query much better. Include that film's plot before choosing its evidence.
  const skippedPassageReads=selected.size-plotRows.length-subtitleRows.length;
  const presentPlots=new Set(plotRows),subtitleMovieIds=[...subtitleMovies];
  let additionalPlotPassages=0;
  for(let start=0;start<subtitleMovieIds.length;start+=400){
   const batch=subtitleMovieIds.slice(start,start+400);
   for(const row of db.prepare(`SELECT rowid FROM documents WHERE movie_id IN (${batch.map(()=>'?').join(',')})`).all(...batch)){
    if(!presentPlots.has(row.rowid)){presentPlots.add(row.rowid);plotRows.push(row.rowid);additionalPlotPassages++;}
   }
  }
  const docs=[];
  for(const [source,rows] of [['plot',plotRows],['subtitle',subtitleRows]]){
   rows.sort((a,b)=>a-b);
   const table=source==='plot'?'documents':'subtitle_documents';
   for(let start=0;start<rows.length;start+=400){const batch=rows.slice(start,start+400);
    for(const doc of db.prepare(`SELECT * FROM ${table} WHERE rowid IN (${batch.map(()=>'?').join(',')})`).all(...batch))docs.push({movieId:doc.movie_id,text:doc.text,excerpt:doc.excerpt,vector:floats(doc.embedding),
     ...(source==='subtitle'?{source:'subtitle',language:doc.language,startMs:doc.start_ms,endMs:doc.end_ms,sourceUrl:doc.source_url,quality:doc.quality}:{})});
   }
  }
  const frequency=new Map(),termFrequency=cache.prepare('SELECT films FROM subtitle_df WHERE term=?');
  for(const term of interpreted.terms)frequency.set(term,termFrequency.get(term)?.films||0);
  const candidateMovies=new Set(docs.map(doc=>doc.movieId));
  return {docs,movies:movies.filter(movie=>candidateMovies.has(movie.id)),interpretation:interpreted,phrases,
   dialogueCorpus:{filmCount:Number(getMeta().subtitleFilms||0),frequency},
   stats:{totalPassages:ids.length,shortlistedPassages:docs.length,skippedPassageReads,additionalPlotPassages,matchingPhrases:phrases.length,compactVectorBytes:vectors.byteLength,loadedFromSnapshot,semanticLimit,lexicalLimit,
    timings:{setupMs:Math.round(setupDone-started),vectorMs:Math.round(vectorDone-setupDone),choiceMs:Math.round(chosen-vectorDone),textMs:Math.round(lexicalDone-chosen),readMs:Math.round(performance.now()-lexicalDone)}}};
 }
 function selectDialogue(db,query,movies,{limit=1200}={}){
  const started=performance.now(),interpretation=interpretQuery(query,movies),frequency=new Map();
  const count=cache.prepare('SELECT films FROM subtitle_df WHERE term=?');
  for(const term of interpretation.terms)frequency.set(term,count.get(term)?.films||0);
  const corpus={filmCount:Number(getMeta().subtitleFilms||0),frequency},selected=new Set(),eligible=JSON.stringify(movies.map(movie=>movie.id));
  // Drive the join from the FTS matches. Otherwise SQLite may scan every
  // subtitle row through the source index, repeating MATCH millions of times.
  const find=cache.prepare(`SELECT p.source_rowid FROM passage_fts CROSS JOIN passages p ON p.id=passage_fts.rowid
   WHERE passage_fts MATCH ? AND p.source='subtitle' AND p.movie_id IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ?`);
  for(const fragment of quotedDialogue(query).length?quotedDialogue(query):[query]){
   const normalized=normalize(fragment),tokens=new Set(normalized.split(' ')),terms=interpretation.terms.filter(term=>tokens.has(term));
   if(!terms.length)continue;
   const expressions=['dialogue : '+quote(normalized)];
   const anchors=terms.filter(term=>frequency.get(term)>0).sort((a,b)=>frequency.get(a)-frequency.get(b)).slice(0,2);
   if(anchors.length===2)expressions.push('dialogue : ('+anchors.map(quote).join(' AND ')+')');
   for(const expression of expressions)for(const row of find.all(expression,eligible,limit))selected.add(row.source_rowid);
  }
  const rows=[...selected].sort((a,b)=>a-b),docs=[];
  for(let start=0;start<rows.length;start+=400){const batch=rows.slice(start,start+400);
   for(const doc of db.prepare(`SELECT * FROM subtitle_documents WHERE rowid IN (${batch.map(()=>'?').join(',')})`).all(...batch))docs.push({movieId:doc.movie_id,text:doc.text,excerpt:doc.excerpt,vector:floats(doc.embedding),source:'subtitle',language:doc.language,startMs:doc.start_ms,endMs:doc.end_ms,sourceUrl:doc.source_url,quality:doc.quality});
  }
  const found=new Set(docs.map(doc=>doc.movieId));
  return {docs,movies:movies.filter(movie=>found.has(movie.id)),interpretation,dialogueCorpus:corpus,stats:{subtitleCandidates:docs.length,ms:Math.round(performance.now()-started)}};
 }
 function selectName(db,query,movies,{limit=5000}={}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>10000)throw new Error('Invalid name candidate limit');
  const started=performance.now(),interpretation=interpretQuery(query,movies),person=interpretation.person;
  if(!person)throw new Error('A recognized person name is required');
  const expression='text : ('+person.aliases.map(quote).join(' OR ')+')',eligible=JSON.stringify(movies.map(movie=>movie.id));
  const rows=cache.prepare(`SELECT p.source_rowid FROM passage_fts CROSS JOIN passages p ON p.id=passage_fts.rowid
   WHERE passage_fts MATCH ? AND p.source='plot' AND p.movie_id IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ?`).all(expression,eligible,limit),docs=[];
  for(let start=0;start<rows.length;start+=400){const batch=rows.slice(start,start+400).map(row=>row.source_rowid);
   for(const row of db.prepare(`SELECT movie_id,text,excerpt FROM documents WHERE rowid IN (${batch.map(()=>'?').join(',')})`).all(...batch))docs.push({movieId:row.movie_id,text:row.text,excerpt:row.excerpt});
  }
  const found=new Set(docs.map(doc=>doc.movieId));
  return {docs,movies:movies.filter(movie=>found.has(movie.id)),interpretation,stats:{nameCandidates:docs.length,timings:{textMs:Math.round(performance.now()-started)}}};
 }
 function selectTopic(db,query,vector,movies){
  const started=performance.now(),interpretation=interpretQuery(query,movies);
  const plots=interpretation.terms.length?selectPlots(db,query,vector,movies,{limit:400,lexicalLimit:200}):{candidates:[],stats:{totalPlotPassages:0}};
  const selected=new Set(plots.candidates.map(row=>row.id)),pattern=synonymTitlePattern(query),normalized=normalize(query);
  // Exact and synonym titles remain candidates even outside the semantic pool.
  for(const movie of movies)if(normalize(movie.title)===normalized||pattern.test(normalize(movie.title)))selected.add(movie.id);
  const ids=[...selected],docs=[];
  for(let start=0;start<ids.length;start+=400){const batch=ids.slice(start,start+400);
   for(const row of db.prepare(`SELECT movie_id,text,excerpt,embedding FROM documents WHERE movie_id IN (${batch.map(()=>'?').join(',')})`).all(...batch))docs.push({movieId:row.movie_id,text:row.text,excerpt:row.excerpt,vector:floats(row.embedding)});
  }
  const found=new Set(docs.map(doc=>doc.movieId));
  return {docs,movies:movies.filter(movie=>found.has(movie.id)),interpretation,stats:{route:'topic',totalPlotPassages:plots.stats.totalPlotPassages,shortlistedPassages:docs.length,timings:{textMs:Math.round(performance.now()-started)}}};
 }
 function ensurePlotText(db){
  const generation=getMeta().plotGeneration||'';
  if(getMeta().plotTextGeneration===generation&&getMeta().plotTextFormat==='body-v1')return;
  cache.exec(`BEGIN;CREATE TABLE IF NOT EXISTS plot_search(id INTEGER PRIMARY KEY,movie_id INTEGER NOT NULL,body TEXT NOT NULL);
   CREATE VIRTUAL TABLE IF NOT EXISTS plot_search_fts USING fts5(body,content='plot_search',content_rowid='id',tokenize='unicode61 remove_diacritics 2');
   DELETE FROM plot_search;`);
  try{
   const put=cache.prepare('INSERT INTO plot_search VALUES(?,?,?)');
   for(const row of db.prepare('SELECT rowid,movie_id,excerpt FROM documents').iterate())if(row.excerpt?.trim()&&!/^Subjects:/i.test(row.excerpt))put.run(row.rowid,row.movie_id,row.excerpt);
   cache.exec("INSERT INTO plot_search_fts(plot_search_fts) VALUES('rebuild')");
   putMeta.run('plotTextGeneration',generation);putMeta.run('plotTextFormat','body-v1');cache.exec('COMMIT');
  }catch(error){cache.exec('ROLLBACK');throw error;}
 }
 function selectPlotClues(db,query,movies){
  const filler=new Set(['our','their','she','her','his','they','them','who','that','про','фильм','кино']);
  const terms=words(query).filter(term=>!filler.has(term)).slice(0,8);
  if(terms.length<2||!movies.length)return [];
  ensurePlotText(db);
  const pairs=terms.flatMap((term,i)=>terms.slice(i+1,i+3).map(other=>`NEAR(${quote(term)} ${quote(other)}, 16)`));
  const works=new Map(movies.map(({id,workId})=>[id,workId??id]));
  const rows=cache.prepare(`SELECT p.movie_id AS id,p.body AS plot FROM plot_search_fts JOIN plot_search p ON p.id=plot_search_fts.rowid
   WHERE plot_search_fts MATCH ? AND p.movie_id IN (SELECT value FROM json_each(?)) ORDER BY rank,p.id LIMIT 160`)
   .all(pairs.join(' OR '),JSON.stringify([...works.keys()]));
  return uniqueWorks(rows,id=>works.get(id)).slice(0,40);
 }
 function selectPlots(db,query,vector,movies,{limit=400,lexicalLimit=200}={}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>2000)throw new Error('Invalid plot candidate limit');
  if(!Number.isSafeInteger(lexicalLimit)||lexicalLimit<0||lexicalLimit>2000)throw new Error('Invalid plot text limit');
  const started=performance.now();ensurePlotText(db);const state=loadPlotVectors();
  if(state.ids.length&&vector.length!==state.dimensions)throw new Error('Query and plot vector dimensions differ');
  const allowed=new Map(movies.map(movie=>[movie.id,movie])),best=new Map();
  for(let i=0;i<state.ids.length;i++){
   const movieId=state.movieIds[i];if(!allowed.has(movieId))continue;
   let score=0;const offset=i*state.dimensions;
   for(let d=0;d<state.dimensions;d++)score+=state.vectors[offset+d]*vector[d];
   score*=state.scales[i];const previous=best.get(movieId);
   if(!previous||score>previous.score)best.set(movieId,{i,score});
  }
  // Keep a separate budget for plot works, with no subtitle similarity floor.
  // Weak candidates are evidence for the next ranking stage, not UI matches.
  const works=new Map();
  for(const [id,item] of best){const key=allowed.get(id).workId??id,old=works.get(key);if(!old||item.score>old.score)works.set(key,item);}
  const heap=[];for(const item of works.values())top(heap,{id:item.i,score:item.score},limit);
  const rows=heap.sort((a,b)=>b.score-a.score).map(item=>({row:state.sourceRows[item.id],score:item.score}));
  const find=db.prepare('SELECT movie_id,excerpt FROM documents WHERE rowid=?');
  const candidates=rows.map((item,i)=>{const doc=find.get(item.row);return {id:doc.movie_id,plot:doc.excerpt,score:item.score,semanticRank:i+1,route:'plot-semantic'};});
  const selected=new Set(candidates.map(row=>allowed.get(row.id).workId??row.id));
  const byWork=new Map(candidates.map(row=>[allowed.get(row.id).workId??row.id,row]));
  const terms=words(query).filter(term=>!new Set(['he','she','his','her','they','their','them','you','your','my','we','our','it','its','but','has','have','had','who','that']).has(term));
  if(lexicalLimit&&terms.length){
   const expression=terms.slice(0,32).map(quote).join(' OR '),eligible=JSON.stringify([...allowed.keys()]);
   const hits=cache.prepare(`SELECT p.movie_id,p.body,bm25(plot_search_fts) relevance FROM plot_search_fts JOIN plot_search p ON p.id=plot_search_fts.rowid
    WHERE plot_search_fts MATCH ? AND p.movie_id IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ?`).all(expression,eligible,lexicalLimit*3);
   let added=0;const lexicalWorks=new Map();
   for(const row of hits){const key=allowed.get(row.movie_id).workId??row.movie_id;
    if(!lexicalWorks.has(key))lexicalWorks.set(key,lexicalWorks.size+1);
    if(selected.has(key)){
     const previous=byWork.get(key);if(previous){previous.lexicalRank??=lexicalWorks.get(key);if(!previous.plot.includes(row.body)&&previous.plot.length+row.body.length<2000)previous.plot+='\n'+row.body;}
     continue;
    }
    selected.add(key);const candidate={id:row.movie_id,plot:row.body,score:0,lexicalRank:lexicalWorks.get(key),route:'plot-lexical'};candidates.push(candidate);byWork.set(key,candidate);if(++added>=lexicalLimit)break;}
  }
  for(const candidate of candidates)candidate.fusionScore=(candidate.semanticRank?1/(60+candidate.semanticRank):0)+(candidate.lexicalRank?1/(60+candidate.lexicalRank):0);
  candidates.sort((a,b)=>b.fusionScore-a.fusionScore||a.id-b.id);
  return {candidates,stats:{totalPlotPassages:state.ids.length,candidatePlots:candidates.length,ms:Math.round(performance.now()-started)}};
 }
 function relatedPlots(db,seed,movies,referenceVector=null){
  const started=performance.now();
  // Similarity compares plots only. Loading all subtitle vectors here wastes memory
  // and can time out after a subtitle batch, even when the plots have not changed.
  const {vectors,ids,movieIds,sourceRows,subtitles,scales,dimensions}=loadPlotVectors();
  let source=[];
  const getSource=db.prepare('SELECT excerpt,embedding FROM documents WHERE movie_id=? ORDER BY part LIMIT 3');
  for(const id of [seed.id,...(seed.memberIds||[]).filter(id=>id!==seed.id)]){
   source=getSource.all(id).filter(doc=>doc.excerpt?.trim());if(source.length)break;
  }
  if(!source.length)throw Object.assign(new Error('This film needs an indexed plot before similar films can be found.'),{code:'NO_PLOT'});
  if(referenceVector&&referenceVector.length!==dimensions)throw new Error('Incompatible reference vector');
  const vector=referenceVector?Float32Array.from(referenceVector):new Float32Array(dimensions);
  if(!referenceVector)for(const doc of source){const values=floats(doc.embedding);if(values.length!==dimensions)throw new Error('Incompatible plot vectors');for(let d=0;d<dimensions;d++)vector[d]+=values[d]/source.length;}
  const magnitude=Math.hypot(...vector);if(!magnitude)throw new Error('Empty source plot vector');
  for(let d=0;d<dimensions;d++)vector[d]/=magnitude;
  const allowed=new Set(movies.map(movie=>movie.id)),excluded=new Set(seed.memberIds||[seed.id]);
  const best=new Map();
  for(let i=0;i<ids.length;i++){
   if(subtitles[i]||!allowed.has(movieIds[i])||excluded.has(movieIds[i]))continue;
   let score=0,offset=i*dimensions;
   for(let d=0;d<dimensions;d++)score+=vectors[offset+d]*vector[d];
   score*=scales[i];
   const previous=best.get(movieIds[i]);if(!previous||score>previous.score)best.set(movieIds[i],{i,score});
  }
  const heap=[];for(const item of best.values())top(heap,{id:item.i,score:item.score},1200);
  const rows=heap.map(item=>sourceRows[item.id]).sort((a,b)=>a-b),docs=[];
  for(let start=0;start<rows.length;start+=400){const batch=rows.slice(start,start+400);
   for(const doc of db.prepare('SELECT movie_id,text,excerpt,embedding FROM documents WHERE rowid IN ('+batch.map(()=>'?').join(',')+')').all(...batch))
    docs.push({movieId:doc.movie_id,text:doc.text,excerpt:doc.excerpt,vector:floats(doc.embedding)});
  }
  return {vector,docs,stats:{candidatePlots:docs.length,sourcePassages:source.length,ms:Math.round(performance.now()-started)}};
 }
 return {sync,syncPlots,select,selectDialogue,selectName,selectTopic,selectPlots,selectPlotClues,relatedPlots,warm(){load();},warmPlots(db){ensurePlotText(db);loadPlotVectors();},isBuilt(){const meta=getMeta();return meta.format===FORMAT&&meta.model===MODEL_KEY;},close(){vectors=null;plotVectors=null;cache.close();}};
}
