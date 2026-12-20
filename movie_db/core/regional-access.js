// Ways to watch outside the US. The provider catalogues were collected for the US, so members abroad were shown
// services they cannot use. TMDB (with data from JustWatch) gives every country's options for a title in one request;
// we keep only the countries listed here.
export const regions=[{code:'US',name:'United States'},{code:'FR',name:'France'},{code:'PT',name:'Portugal'}];
export const storedRegions=regions.map(r=>r.code).filter(code=>code!=='US');
export const regionName=code=>regions.find(r=>r.code===code)?.name||code;
// "US" (or nothing) keeps the existing US catalogue behaviour.
export const normalizeRegion=value=>{const code=String(value||'').toUpperCase();return storedRegions.includes(code)?code:'';};
const tmdbTypes={flatrate:'subscription',free:'free',ads:'ads',rent:'rent',buy:'buy'};

// standalone is for a separate file that has no movies table to refer to.
export function ensureRegionalSchema(db,{standalone=false}={}){const movie=standalone?'':' REFERENCES movies(id) ON DELETE CASCADE';db.exec(`CREATE TABLE IF NOT EXISTS regional_watch_checks(
 movie_id INTEGER NOT NULL${movie},country_code TEXT NOT NULL,link TEXT,checked_at TEXT NOT NULL,
 PRIMARY KEY(movie_id,country_code));
CREATE TABLE IF NOT EXISTS regional_watch_options(
 movie_id INTEGER NOT NULL${movie},country_code TEXT NOT NULL,access_type TEXT NOT NULL,
 provider_id INTEGER NOT NULL,provider_name TEXT NOT NULL,priority INTEGER,
 PRIMARY KEY(movie_id,country_code,access_type,provider_id))`);}

const hasTables=db=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='regional_watch_options'").get();

// Turns one TMDB watch/providers response into the rows we store for each kept country.
export function parseWatchProviders(response,countries=storedRegions){
 const out=[];
 for(const country of countries){
  const entry=response?.results?.[country],options=[];
  for(const [key,accessType] of Object.entries(tmdbTypes))for(const p of entry?.[key]||[]){
   if(!Number.isInteger(p.provider_id)||!p.provider_name)continue;
   // An "Amazon Channel" or "Apple TV Channel" is an add-on bought on top of another subscription.
   const type=accessType==='subscription'&&/\bChannel$/i.test(p.provider_name.trim())?'channel_subscription':accessType;
   options.push({accessType:type,providerId:p.provider_id,providerName:p.provider_name.trim(),priority:Number.isInteger(p.display_priority)?p.display_priority:null});
  }
  const link=typeof entry?.link==='string'&&/^https:\/\/www\.themoviedb\.org\//.test(entry.link)?entry.link:null;
  out.push({country,link,options});
 }
 return out;
}

export function saveRegionalCheck(db,movieId,parsed,checkedAt=new Date().toISOString()){
 const check=db.prepare('INSERT INTO regional_watch_checks VALUES(?,?,?,?) ON CONFLICT(movie_id,country_code) DO UPDATE SET link=excluded.link,checked_at=excluded.checked_at');
 const clear=db.prepare('DELETE FROM regional_watch_options WHERE movie_id=? AND country_code=?');
 const add=db.prepare('INSERT OR IGNORE INTO regional_watch_options VALUES(?,?,?,?,?,?)');
 for(const {country,link,options} of parsed){
  check.run(movieId,country,link,checkedAt);clear.run(movieId,country);
  for(const o of options)add.run(movieId,country,o.accessType,o.providerId,o.providerName,o.priority);
 }
}

// For the film details: every kept country, whether it was checked, and its options.
export function readRegionalAccess(db,movieIds){
 const result={};
 if(!hasTables(db)||!movieIds.length)return result;
 const ids=JSON.stringify(movieIds);
 for(const row of db.prepare('SELECT country_code,max(checked_at) checked_at,max(link) link FROM regional_watch_checks WHERE movie_id IN (SELECT value FROM json_each(?)) GROUP BY country_code').all(ids))
  result[row.country_code]={checkedAt:row.checked_at,link:row.link,options:[]};
 const seen=new Set();
 for(const row of db.prepare('SELECT * FROM regional_watch_options WHERE movie_id IN (SELECT value FROM json_each(?)) ORDER BY country_code,coalesce(priority,999),provider_name').all(ids)){
  // Plans of one service ("Netflix", "Netflix Standard with Ads") are shown once; add-on channels keep their full name.
  const name=row.access_type==='channel_subscription'?row.provider_name:serviceName(row.provider_name);
  const key=[row.country_code,row.access_type,name].join('|');if(seen.has(key)||!result[row.country_code])continue;seen.add(key);
  result[row.country_code].options.push({accessType:row.access_type,providerName:name});
 }
 return result;
}

// The service itself, without the plan: "Netflix Standard with Ads" and "Netflix" are both Netflix.
export const serviceName=name=>String(name).replace(/\s+(?:Standard\s+with\s+Ads|Free\s+with\s+Ads|with\s+Ads|Amazon\s+Channel|Apple\s+TV\s+Channel|Roku\s+Premium\s+Channel)$/i,'').trim();
const includedTypes=new Set(['subscription','free','ads','channel_subscription']);
// For the catalogue: movie id -> {FR:{types:Set, services:[included or free services]}, ...}.
// A checked film with no options gets empty values, so it is known to be unavailable there.
export function readRegionalAccessTypes(db){
 const map=new Map();
 if(!hasTables(db))return map;
 const entry=(id,country)=>{if(!map.has(id))map.set(id,{});const m=map.get(id);return m[country]??={types:new Set(),services:[]};};
 for(const row of db.prepare('SELECT movie_id,country_code FROM regional_watch_checks').all())entry(row.movie_id,row.country_code);
 for(const row of db.prepare('SELECT movie_id,country_code,access_type,provider_name FROM regional_watch_options ORDER BY movie_id,country_code,coalesce(priority,999)').all()){
  const e=entry(row.movie_id,row.country_code);e.types.add(row.access_type);
  const name=serviceName(row.provider_name);if(includedTypes.has(row.access_type)&&!e.services.includes(name))e.services.push(name);
 }
 return map;
}
