import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ensureAccountActivity,recordAccountActivity,listActivityEvents} from './account-activity.js';
import {createSearchLog} from './search-log.js';
import {ensureApprovals} from './account-approvals.js';
const known=`WITH known(email) AS (
 SELECT email FROM frame_users UNION SELECT email FROM frame_account_bindings UNION SELECT email FROM frame_account_sessions
 UNION SELECT user_id FROM user_watchlist UNION SELECT user_id FROM user_categories
 EXCEPT SELECT email FROM frame_account_approvals WHERE status<>'approved')`;
const bad=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
export function createAdmin(db,{dataPath,now=Date.now}={}){
 ensureAccountActivity(db);ensureApprovals(db,now);
 const searches=createSearchLog(db,{now});
 db.exec('CREATE TABLE IF NOT EXISTS frame_admin_audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,subject TEXT NOT NULL,affected INTEGER NOT NULL,created_at INTEGER NOT NULL)');
 async function statusFile(name){try{return JSON.parse(await readFile(join(dataPath,'subtitles/opensubtitles',name),'utf8'));}catch(error){if(error.code==='ENOENT')return null;return {unavailable:true};}}
 return {
  searches(params){return searches.list(params);},
  recordSearch(email,event){searches.record(email,event);},
  async overview(){
   const at=now();
   const users=db.prepare(known+' SELECT count(*) n FROM known').get().n;
   const sessions=db.prepare('SELECT count(*) n,count(DISTINCT email) users FROM frame_account_sessions WHERE expires_at>?').get(at);
   const recent=db.prepare('SELECT count(*) n FROM frame_users WHERE last_seen_at>=?').get(at-300000).n;
   const [importer,supervisor]=await Promise.all([statusFile('catalogue-import-status.json'),statusFile('catalogue-import-supervisor-status.json')]);
   // Whitelist fields: importer files and credential paths never go to browsers.
   const subtitleImport=importer&&!importer.unavailable?{state:importer.state,updatedAt:importer.updatedAt,remaining:importer.remaining,pending:importer.pending,
    indexed:importer.totals?.indexed||0,timingReview:importer.totals?.['needs-timing-review']||0,noTrack:importer.totals?.['no-track-found']||0,
    quota:importer.quota?{remaining:importer.quota.remaining,requests:importer.quota.requests,resetTime:importer.quota.resetTime}:null,
    nextAttemptAt:supervisor?.nextAttemptAt||null}:null;
   return {generatedAt:at,users,validSessions:sessions.n,signedInUsers:sessions.users,recentUsers:recent,subtitleImport,activityAvailableFrom:db.prepare('SELECT min(last_at) at FROM frame_user_activity').get().at};
  },
  users(query=''){
   query=String(query).trim().toLowerCase();if(query.length>254)throw bad('Email search is too long.');
   const at=now();
   return db.prepare(known+` SELECT k.email,u.first_seen_at firstSeenAt,u.last_seen_at lastSeenAt,
    coalesce(u.last_sign_in_at,(SELECT max(created_at) FROM frame_account_sessions WHERE email=k.email)) lastSignInAt,
    (SELECT count(*) FROM frame_account_sessions WHERE email=k.email AND expires_at>?) validSessions,
    (SELECT count(*) FROM user_watchlist WHERE user_id=k.email) watchlistCount,
    (SELECT count(*) FROM user_categories WHERE user_id=k.email) categoryCount
    FROM known k LEFT JOIN frame_users u ON u.email=k.email WHERE instr(lower(k.email),?)>0 ORDER BY u.last_seen_at DESC,k.email LIMIT 500`).all(at,query);
  },
  activity(email=''){
   if(typeof email!=='string'||email.length>254)throw bad('Invalid user filter.');
   return db.prepare('SELECT email,day,kind,count,last_at lastAt FROM frame_user_activity WHERE (?=\'\' OR email=?) ORDER BY last_at DESC,email,kind LIMIT 200').all(email,email);
  },
  // A user's Favorites, Recommendations and categories, newest first.
  savedLists(email){
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw bad('Choose a user.');email=email.trim().toLowerCase();
   const has=name=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
   const list=table=>has(table)?db.prepare(`SELECT m.id,m.title,m.year,m.director,l.added_at addedAt FROM ${table} l JOIN movies m ON m.id=l.movie_id WHERE l.user_id=? ORDER BY l.added_at DESC,m.title`).all(email):[];
   const categories=has('user_categories')?db.prepare('SELECT id,name,created_at createdAt FROM user_categories WHERE user_id=? ORDER BY name COLLATE NOCASE').all(email).map(category=>({...category,
    movies:has('category_movies')?db.prepare('SELECT m.id,m.title,m.year,m.director,c.added_at addedAt FROM category_movies c JOIN movies m ON m.id=c.movie_id WHERE c.category_id=? ORDER BY c.added_at DESC,m.title').all(category.id):[]})):[];
   return {email,favorites:list('user_watchlist'),recommendations:list('user_recommendations'),watched:list('user_watched'),categories};
  },
  audit(){return db.prepare('SELECT actor,action,subject,affected,created_at createdAt FROM frame_admin_audit ORDER BY id DESC LIMIT 200').all();},
  revokeSessions(actor,email){
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw bad('Enter a valid user email.');email=email.trim().toLowerCase();
   const at=now();db.exec('BEGIN IMMEDIATE');
   try{db.prepare('DELETE FROM frame_session_activity WHERE token_hash IN (SELECT token_hash FROM frame_account_sessions WHERE email=?)').run(email);const affected=db.prepare('DELETE FROM frame_account_sessions WHERE email=?').run(email).changes;
    db.prepare('INSERT INTO frame_admin_audit(actor,action,subject,affected,created_at) VALUES(?,?,?,?,?)').run(actor,'sessions-revoked',email,affected,at);db.exec('COMMIT');return {affected};
   }catch(error){db.exec('ROLLBACK');throw error;}
  },
  record(email,kind,details=null){recordAccountActivity(db,email,kind,now(),details);},
  activityEvents(email,day,kind){
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw bad('Choose a user.');
   if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw bad('Choose a day.');
   if(typeof kind!=='string'||!/^[a-z-]{1,40}$/.test(kind))throw bad('Choose an activity.');
   return listActivityEvents(db,{email:email.trim().toLowerCase(),day,kind});
  }
 };
}
