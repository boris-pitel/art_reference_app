import {createHash} from 'node:crypto';
import {MODEL_KEY} from '../isearch/core.js';
import {subtitleChunks} from './parse.js';
const chunkVersion='timed-v2-100words-25overlap-120seconds-30gap';

export function ensureSubtitleSchema(index){
  index.exec(`CREATE TABLE IF NOT EXISTS subtitle_tracks (
    movie_id INTEGER NOT NULL,source_key TEXT NOT NULL,title TEXT NOT NULL,year INTEGER NOT NULL,
    language TEXT NOT NULL,source_url TEXT NOT NULL,license_url TEXT NOT NULL,quality TEXT NOT NULL,
    content_hash TEXT NOT NULL,cues_json TEXT NOT NULL,checked_at TEXT NOT NULL,
    PRIMARY KEY(movie_id,source_key));
    CREATE TABLE IF NOT EXISTS subtitle_documents (
    movie_id INTEGER NOT NULL,source_key TEXT NOT NULL,part INTEGER NOT NULL,hash TEXT NOT NULL,
    text TEXT NOT NULL,excerpt TEXT NOT NULL,embedding BLOB NOT NULL,start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,language TEXT NOT NULL,source_url TEXT NOT NULL,quality TEXT NOT NULL,
    PRIMARY KEY(movie_id,source_key,part));
    CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT)`);
}
export function matchSubtitleMovies(db,film){
  if(!/^movie:[1-9]\d*$/.test(film.tmdbId)||!Number.isInteger(film.year)||!film.title)throw new Error('A verified film identity is required');
  const movies=db.prepare(`SELECT m.id,m.title,m.year FROM movies m JOIN movie_external_ids x ON x.movie_id=m.id
    WHERE x.source='tmdb' AND x.external_id=? AND m.year=? AND m.content_type='film' AND lower(m.title)=lower(?)`).all(film.tmdbId,film.year,film.title);
  if(!movies.length)throw new Error(`No verified catalogue match for ${film.title} (${film.year})`);
  return movies;
}
export function subtitleDocuments(movie,track,cues){
  return subtitleChunks(cues).map(chunk=>{
    const text=`${chunk.text}\nTitle: ${movie.title}. ${movie.year}. English dialogue.`;
    return {...chunk,movieId:movie.id,text,excerpt:chunk.text,hash:createHash('sha256').update(MODEL_KEY+chunkVersion+text).digest('hex')};
  });
}
export async function saveSubtitleTrack(index,movies,track,cues,embed,{replaceAutomatic=false}={}){
  const embedded=/^synology:[1-9]\d*:\d+$/.test(track.key)&&movies.length===1&&
    track.sourceUrl===`https://movies.painterreference.com/?movie=${movies[0].id}`;
  const rightsUrl=track.licenseUrl||track.termsUrl||'';
  if(track.language!=='en'||!['automatic','human'].includes(track.quality)||!/^https:\/\//.test(track.sourceUrl)||
    (!/^https?:\/\//.test(rightsUrl)&&!embedded))throw new Error('Invalid subtitle provenance');
  ensureSubtitleSchema(index);
  const docs=subtitleDocuments(movies[0],track,cues),vectors=[];
  const contentHash=createHash('sha256').update(JSON.stringify({cues,model:MODEL_KEY,chunkVersion,track})).digest('hex');
  const model=index.prepare("SELECT value FROM metadata WHERE key='subtitleModel'").get()?.value;
  const needsCleanup=replaceAutomatic&&movies.some(movie=>index.prepare("SELECT 1 FROM subtitle_tracks WHERE movie_id=? AND quality='automatic'").get(movie.id));
  if(!needsCleanup&&model===MODEL_KEY&&movies.every(movie=>index.prepare('SELECT content_hash FROM subtitle_tracks WHERE movie_id=? AND source_key=?').get(movie.id,track.key)?.content_hash===contentHash&&index.prepare('SELECT count(*) n FROM subtitle_documents WHERE movie_id=? AND source_key=?').get(movie.id,track.key).n===docs.length))return {movies:movies.length,chunks:0,unchanged:true};
  for(let i=0;i<docs.length;i+=16)vectors.push(...await embed(docs.slice(i,i+16).map(doc=>doc.text)));
  if(vectors.length!==docs.length||vectors.some(vector=>!vector?.length||!Array.from(vector).every(Number.isFinite)))throw new Error('Invalid subtitle embeddings');
  index.exec('BEGIN IMMEDIATE');
  try{
    const putTrack=index.prepare('INSERT OR REPLACE INTO subtitle_tracks VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const remove=index.prepare('DELETE FROM subtitle_documents WHERE movie_id=? AND source_key=?');
    const put=index.prepare('INSERT INTO subtitle_documents VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    for(const movie of movies){
      putTrack.run(movie.id,track.key,movie.title,movie.year,track.language,track.sourceUrl,rightsUrl,track.quality,contentHash,JSON.stringify(cues),new Date().toISOString());
      remove.run(movie.id,track.key);
      docs.forEach((doc,i)=>{const vector=Float32Array.from(vectors[i]);put.run(movie.id,track.key,doc.part,doc.hash,doc.text,doc.excerpt,Buffer.from(vector.buffer),doc.startMs,doc.endMs,track.language,track.sourceUrl,track.quality);});
      if(replaceAutomatic&&track.quality==='human'){
        index.prepare("DELETE FROM subtitle_documents WHERE movie_id=? AND source_key IN (SELECT source_key FROM subtitle_tracks WHERE movie_id=? AND quality='automatic')").run(movie.id,movie.id);
        index.prepare("DELETE FROM subtitle_tracks WHERE movie_id=? AND quality='automatic'").run(movie.id);
      }
    }
    const metadata=index.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)');
    metadata.run('subtitleModel',MODEL_KEY);metadata.run('subtitlesBuiltAt',`${Date.now()}-${Math.random().toString(36).slice(2)}`);
    index.exec('COMMIT');
    return {movies:movies.length,chunks:docs.length*movies.length,unchanged:false};
  }catch(error){index.exec('ROLLBACK');throw error;}
}

export function readSubtitleDocuments(index){
  if(!index.prepare("SELECT name FROM sqlite_master WHERE name='subtitle_documents'").get())return [];
  if(index.prepare("SELECT value FROM metadata WHERE key='subtitleModel'").get()?.value!==MODEL_KEY)return [];
  return index.prepare('SELECT * FROM subtitle_documents').all().map(doc=>({movieId:doc.movie_id,text:doc.text,excerpt:doc.excerpt,
    vector:new Float32Array(Uint8Array.from(doc.embedding).buffer),source:'subtitle',language:doc.language,
    startMs:doc.start_ms,endMs:doc.end_ms,sourceUrl:doc.source_url,quality:doc.quality}));
}
