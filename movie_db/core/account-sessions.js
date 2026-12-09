import {randomBytes,createHash} from 'node:crypto';
import {ensureAccountActivity,touchAccount,recordAccountActivity} from './account-activity.js';
const digest=value=>createHash('sha256').update(value).digest('hex');
const cookieName='frame_session';
export function createAccountSessions(db,{now=Date.now,days=14}={}){
 db.exec(`CREATE TABLE IF NOT EXISTS frame_account_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS frame_account_sessions_email ON frame_account_sessions(email);`);
 // Keep the existing session schema compatible with an older running server.
 db.exec('CREATE TABLE IF NOT EXISTS frame_session_activity(token_hash TEXT PRIMARY KEY,last_seen_at INTEGER NOT NULL)');
 ensureAccountActivity(db);
 db.exec(`INSERT INTO frame_users(email,first_seen_at,last_seen_at,last_sign_in_at) SELECT s.email,min(s.created_at),max(a.last_seen_at),max(s.created_at) FROM frame_account_sessions s LEFT JOIN frame_session_activity a ON a.token_hash=s.token_hash GROUP BY s.email
 ON CONFLICT(email) DO UPDATE SET last_sign_in_at=max(coalesce(frame_users.last_sign_in_at,0),excluded.last_sign_in_at);`);
 function token(req){const value=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);return /^[A-Za-z0-9_-]{43}$/.test(value||'')?value:null;}
 function cookie(value,{secure=true,clear=false}={}){return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear?0:days*86400}${secure?'; Secure':''}`;}
 return {
  issue(email,options){if(typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email))throw Error('A verified account email is required.');email=email.trim().toLowerCase();const value=randomBytes(32).toString('base64url'),at=now(),key=digest(value);db.prepare('DELETE FROM frame_session_activity WHERE token_hash IN (SELECT token_hash FROM frame_account_sessions WHERE expires_at<=?)').run(at);db.prepare('DELETE FROM frame_account_sessions WHERE expires_at<=?').run(at);db.prepare('INSERT INTO frame_account_sessions(token_hash,email,created_at,expires_at) VALUES(?,?,?,?)').run(key,email,at,at+days*86400000);db.prepare('INSERT INTO frame_session_activity VALUES(?,?)').run(key,at);touchAccount(db,email,at,{signIn:true});recordAccountActivity(db,email,'sign-in',at,options?.details);return {cookie:cookie(value,options),expiresAt:at+days*86400000};},
  identify(req){const value=token(req);if(!value)return null;const at=now(),key=digest(value),row=db.prepare('SELECT s.email,s.expires_at,a.last_seen_at FROM frame_account_sessions s LEFT JOIN frame_session_activity a ON a.token_hash=s.token_hash WHERE s.token_hash=?').get(key);if(!row||row.expires_at<=at)return null;if(row.last_seen_at===null||at-row.last_seen_at>=60000){db.prepare('INSERT INTO frame_session_activity VALUES(?,?) ON CONFLICT(token_hash) DO UPDATE SET last_seen_at=excluded.last_seen_at').run(key,at);touchAccount(db,row.email,at);}return {id:row.email,email:row.email,method:'frame'};},
  revoke(req,options){const value=token(req);if(value){const key=digest(value),row=db.prepare('SELECT email,expires_at FROM frame_account_sessions WHERE token_hash=?').get(key);db.prepare('DELETE FROM frame_session_activity WHERE token_hash=?').run(key);db.prepare('DELETE FROM frame_account_sessions WHERE token_hash=?').run(key);if(row&&row.expires_at>now())recordAccountActivity(db,row.email,'sign-out',now(),options?.details);}return cookie('',{...options,clear:true});},
  revokeAll(email){email=email.trim().toLowerCase();db.prepare('DELETE FROM frame_session_activity WHERE token_hash IN (SELECT token_hash FROM frame_account_sessions WHERE email=?)').run(email);db.prepare('DELETE FROM frame_account_sessions WHERE email=?').run(email);}
 };
}
