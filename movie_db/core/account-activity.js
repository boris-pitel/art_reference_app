const kinds=new Set(['sign-in','sign-out','browse','story-search','similar-films','watchlist-change','category-change','download-management']);
const cleaned=new WeakMap();
export function ensureAccountActivity(db){
 db.exec(`CREATE TABLE IF NOT EXISTS frame_users(email TEXT PRIMARY KEY,first_seen_at INTEGER NOT NULL,last_seen_at INTEGER,last_sign_in_at INTEGER);
 CREATE TABLE IF NOT EXISTS frame_user_activity(email TEXT NOT NULL,day TEXT NOT NULL,kind TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(email,day,kind));`);
}
export function touchAccount(db,email,at=Date.now(),{signIn=false}={}){
 db.prepare(`INSERT INTO frame_users VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET
 last_seen_at=excluded.last_seen_at,last_sign_in_at=CASE WHEN ? THEN excluded.last_sign_in_at ELSE frame_users.last_sign_in_at END`).run(email,at,at,signIn?at:null,Number(signIn));
}
export function recordAccountActivity(db,email,kind,at=Date.now()){
 if(!kinds.has(kind)||typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))return;
 const previous=db.prepare('SELECT last_seen_at FROM frame_users WHERE email=?').get(email);
 if(!previous||previous.last_seen_at===null||at-previous.last_seen_at>=60000)touchAccount(db,email,at);
 const day=new Date(at).toISOString().slice(0,10);
 if(cleaned.get(db)!==day){db.prepare('DELETE FROM frame_user_activity WHERE day<?').run(new Date(at-90*86400000).toISOString().slice(0,10));cleaned.set(db,day);}
 db.prepare(`INSERT INTO frame_user_activity VALUES(?,?,?,1,?) ON CONFLICT(email,day,kind) DO UPDATE SET count=count+1,last_at=excluded.last_at`).run(email,day,kind,at);
}
