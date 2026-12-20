const kinds=new Set(['sign-in','sign-out','browse','describe-film','story-search','similar-films','watchlist-change','watched-change','friend-change','category-change','download-management','recommendation-change','recommendation-email','critic-search']);
const cleaned=new WeakMap();
const MAX_DETAILS=8000;
export function ensureAccountActivity(db){
 db.exec(`CREATE TABLE IF NOT EXISTS frame_users(email TEXT PRIMARY KEY,first_seen_at INTEGER NOT NULL,last_seen_at INTEGER,last_sign_in_at INTEGER);
 CREATE TABLE IF NOT EXISTS frame_user_activity(email TEXT NOT NULL,day TEXT NOT NULL,kind TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(email,day,kind));
 CREATE TABLE IF NOT EXISTS frame_user_activity_events(id INTEGER PRIMARY KEY,email TEXT NOT NULL,day TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL,details_json TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS frame_user_activity_events_group ON frame_user_activity_events(email,day,kind,at);`);
}
export function touchAccount(db,email,at=Date.now(),{signIn=false}={}){
 db.prepare(`INSERT INTO frame_users VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET
 last_seen_at=excluded.last_seen_at,last_sign_in_at=CASE WHEN ? THEN excluded.last_sign_in_at ELSE frame_users.last_sign_in_at END`).run(email,at,at,signIn?at:null,Number(signIn));
}
function detailsJson(details){
 let text='{}';try{text=JSON.stringify(details&&typeof details==='object'?details:{});}catch{}
 return text.length>MAX_DETAILS?JSON.stringify({truncated:true,summary:text.slice(0,MAX_DETAILS)}):text;
}
// Records one successful action: a daily total plus the individual event with its details. Both are kept 90 days.
export function recordAccountActivity(db,email,kind,at=Date.now(),details=null){
 if(!kinds.has(kind)||typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))return;
 const previous=db.prepare('SELECT last_seen_at FROM frame_users WHERE email=?').get(email);
 if(!previous||previous.last_seen_at===null||at-previous.last_seen_at>=60000)touchAccount(db,email,at);
 const day=new Date(at).toISOString().slice(0,10);
 if(cleaned.get(db)!==day){const oldest=new Date(at-90*86400000).toISOString().slice(0,10);db.prepare('DELETE FROM frame_user_activity WHERE day<?').run(oldest);db.prepare('DELETE FROM frame_user_activity_events WHERE day<?').run(oldest);cleaned.set(db,day);}
 db.prepare(`INSERT INTO frame_user_activity VALUES(?,?,?,1,?) ON CONFLICT(email,day,kind) DO UPDATE SET count=count+1,last_at=excluded.last_at`).run(email,day,kind,at);
 db.prepare('INSERT INTO frame_user_activity_events(email,day,kind,at,details_json) VALUES(?,?,?,?,?)').run(email,day,kind,at,detailsJson(details));
}
export function listActivityEvents(db,{email,day,kind},limit=500){
 return db.prepare('SELECT id,at,details_json FROM frame_user_activity_events WHERE email=? AND day=? AND kind=? ORDER BY at DESC,id DESC LIMIT ?').all(email,day,kind,limit)
  .map(row=>{let details={};try{details=JSON.parse(row.details_json);}catch{}return {id:row.id,at:row.at,details};});
}
