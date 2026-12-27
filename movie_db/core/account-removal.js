// Permanently erases everything Kino Lantern keeps about one person. The sign-in itself lives in the shared
// account service and is not touched: signing in again only creates a new request for the owner to decide.
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const fail=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const tableExists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
// Every table with personal rows. The admin audit log is deliberately kept.
const personal=[
 ['frame_session_activity','token_hash IN (SELECT token_hash FROM frame_account_sessions WHERE email=?)'],
 ['frame_account_sessions','email=?'],
 ['category_movies','category_id IN (SELECT id FROM user_categories WHERE user_id=?)'],
 ...['user_categories','user_watchlist','user_recommendations','user_watched'].map(table=>[table,'user_id=?']),
 ['frame_friends','? IN (requester,recipient)'],['frame_recommendation_emails','? IN (sender,recipient)'],
 ...['frame_user_activity_events','frame_user_activity','frame_search_log','frame_ai_usage','piece_guide_usage','frame_membership','frame_account_bindings','frame_users','frame_approval_notices','frame_account_approvals'].map(table=>[table,'email=?']),
];
export function createAccountRemoval(db,{ownerEmail='',membership,grantsPath,now=Date.now}={}){
 const owner=ownerEmail.trim().toLowerCase();
 return function remove(actor,email){
  if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw fail('Enter a valid user email.');
  email=email.trim().toLowerCase();
  if(email===owner)throw fail('The owner account cannot be deleted.');
  if(email===actor)throw fail('You cannot delete your own account.');
  membership.guard(actor,email);
  // Playback history first: if it fails, nothing else is gone and the owner can simply try again.
  let history=0;
  if(grantsPath&&existsSync(grantsPath)){
   const playback=new DatabaseSync(grantsPath);
   try{playback.exec('PRAGMA busy_timeout=3000');for(const table of ['playback_history','streaming_grants'])if(tableExists(playback,table))history+=playback.prepare(`DELETE FROM ${table} WHERE lower(email)=?`).run(email).changes;}finally{playback.close();}
  }
  db.exec('BEGIN IMMEDIATE');
  try{
   let removed=history,sessions=0;
   for(const [table,where] of personal)if(tableExists(db,table)){
    const {changes}=db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(email);
    removed+=changes;if(table==='frame_account_sessions')sessions=changes;
   }
   if(!removed)throw fail('That person has no Kino Lantern account.',404);
   db.prepare('INSERT INTO frame_admin_audit(actor,action,subject,affected,created_at) VALUES(?,?,?,?,?)').run(actor,'account-deleted',email,sessions,now());
   db.exec('COMMIT');return {email,deleted:true};
  }catch(error){db.exec('ROLLBACK');throw error;}
 };
}
