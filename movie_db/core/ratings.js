export function ensureRatingsSchema(db){
 db.exec(`CREATE TABLE IF NOT EXISTS movie_ratings (
  source TEXT NOT NULL,external_id TEXT NOT NULL,score REAL CHECK(score IS NULL OR score BETWEEN 0 AND 10),
  votes INTEGER NOT NULL CHECK(votes>=0),source_url TEXT NOT NULL,checked_at TEXT NOT NULL,
  PRIMARY KEY(source,external_id))`);
}
export function tmdbRatingValues(item){
 if(!Number.isFinite(item?.vote_average)||item.vote_average<0||item.vote_average>10||!Number.isSafeInteger(item.vote_count)||item.vote_count<0)return null;
 return {score:item.vote_count?item.vote_average:null,votes:item.vote_count};
}
export function tmdbRatingSnapshot(item,checkedAt,type=null){
 const inferred=type??item?.media_type??(Object.hasOwn(item||{},'release_date')?'movie':Object.hasOwn(item||{},'first_air_date')?'tv':null);
 const values=tmdbRatingValues(item);
 if(!['movie','tv'].includes(inferred)||!Number.isSafeInteger(item?.id)||item.id<1||!values||!Number.isFinite(Date.parse(checkedAt)))return null;
 return {source:'tmdb',externalId:inferred+':'+item.id,...values,
  sourceUrl:'https://www.themoviedb.org/'+inferred+'/'+item.id,checkedAt:new Date(checkedAt).toISOString()};
}
export function cachedTmdbRatings(value){
 if(!value?.data||!Number.isFinite(Date.parse(value.checkedAt)))return [];
 const array=value=>Array.isArray(value)?value:[];
 const candidates=[[value.data,null],...array(value.data.results).map(item=>[item,null]),
  ...array(value.data.movie_results).map(item=>[item,'movie']),...array(value.data.tv_results).map(item=>[item,'tv'])];
 return candidates.map(([item,type])=>tmdbRatingSnapshot(item,value.checkedAt,type)).filter(Boolean);
}
export function saveTmdbRatings(db,records,{inTransaction=false,batchSize=500}={}){
 // Validate the whole input before writing any batch. Keep precision in storage.
 const valid=records.map(record=>{
  const match=/^(movie|tv):([1-9]\d*)$/.exec(record.externalId||'');
  const item=match&&tmdbRatingSnapshot({id:Number(match[2]),vote_average:record.score===null?0:record.score,vote_count:record.votes},record.checkedAt,match[1]);
  if(!item||record.source!=='tmdb'||record.sourceUrl!==item.sourceUrl||(record.score===null)!==(record.votes===0))throw new Error('Invalid TMDB rating snapshot');
  return item;
 });
 if(!Number.isInteger(batchSize)||batchSize<1)throw new Error('Invalid rating batch size');
 ensureRatingsSchema(db);
 const put=db.prepare(`INSERT INTO movie_ratings VALUES (?,?,?,?,?,?) ON CONFLICT(source,external_id) DO UPDATE SET
  score=excluded.score,votes=excluded.votes,source_url=excluded.source_url,checked_at=excluded.checked_at
  WHERE excluded.checked_at>movie_ratings.checked_at OR (excluded.checked_at=movie_ratings.checked_at AND excluded.votes>movie_ratings.votes)`);
 let changed=0;
 for(let start=0;start<valid.length;start+=batchSize){
  if(!inTransaction)db.exec('BEGIN IMMEDIATE');
  try{for(const item of valid.slice(start,start+batchSize))changed+=put.run(item.source,item.externalId,item.score,item.votes,item.sourceUrl,item.checkedAt).changes;
   if(!inTransaction)db.exec('COMMIT');
  }catch(error){if(!inTransaction)db.exec('ROLLBACK');throw error;}
 }
 return changed;
}
export function ratingsForWork(db,movieIds){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_ratings'").get()||!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get())return [];
 const keys=new Set(db.prepare("SELECT external_id FROM movie_external_ids WHERE source='tmdb' AND movie_id IN (SELECT value FROM json_each(?))")
  .all(JSON.stringify(movieIds)).map(row=>row.external_id).filter(key=>/^(movie|tv):[1-9]\d*$/.test(key)));
 // Conflicting identities must not mix a remake, film, or series rating.
 if(keys.size!==1)return [];
 const row=db.prepare("SELECT * FROM movie_ratings WHERE source='tmdb' AND external_id=?").get([...keys][0]);
 return row?[{source:'tmdb',sourceName:'TMDB',externalId:row.external_id,score:row.score,scale:10,votes:row.votes,sourceUrl:row.source_url,checkedAt:row.checked_at}]:[];
}
