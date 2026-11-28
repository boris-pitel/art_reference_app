export function ensureAccessSchema(db){db.exec(`CREATE TABLE IF NOT EXISTS provider_access_options (
 listing_id INTEGER NOT NULL REFERENCES provider_movies(id) ON DELETE CASCADE,
 country_code TEXT NOT NULL,access_type TEXT NOT NULL,external_provider_id TEXT NOT NULL,
 provider_name TEXT NOT NULL,url TEXT NOT NULL,checked_at TEXT NOT NULL,
 PRIMARY KEY(listing_id,country_code,access_type,external_provider_id))`);}
export function readAccessOptions(db,movieId=null){
 const map=new Map(),supplemental=new Set();
 function add(row){const option={listingId:row.listing_id,countryCode:row.country_code,accessType:row.access_type,externalProviderId:row.external_provider_id,providerName:row.provider_name,url:row.url,checkedAt:row.checked_at};map.set(row.movie_id,[...(map.get(row.movie_id)||[]),option]);}
 if(db.prepare("SELECT name FROM sqlite_master WHERE name='provider_access_options'").get())for(const row of db.prepare('SELECT a.*,p.movie_id FROM provider_access_options a JOIN provider_movies p ON p.id=a.listing_id'+(movieId==null?'':' WHERE p.movie_id=?')).all(...(movieId==null?[]:[movieId]))){add(row);supplemental.add(row.listing_id);}
 for(const row of db.prepare('SELECT a.*,p.id listing_id,p.movie_id,p.provider_id external_provider_id,s.name provider_name FROM availability a JOIN provider_movies p ON p.id=a.provider_movie_id JOIN providers s ON s.id=p.provider_id'+(movieId==null?'':' WHERE p.movie_id=?')).all(...(movieId==null?[]:[movieId])))if(!supplemental.has(row.listing_id))add(row);
 return map;
}
