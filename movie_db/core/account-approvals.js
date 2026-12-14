// The owner decides who may use Frame. A verified account without approval never gets a session.
const tableExists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
export function ensureApprovals(db,now=Date.now){
 if(tableExists(db,'frame_account_approvals'))return;
 db.exec('BEGIN IMMEDIATE');
 try{
  if(!tableExists(db,'frame_account_approvals')){
   db.exec(`CREATE TABLE frame_account_approvals(email TEXT PRIMARY KEY,status TEXT NOT NULL CHECK(status IN ('pending','approved','declined')),
    requested_at INTEGER NOT NULL,decided_at INTEGER)`);
   // Everyone who already used Frame before approvals existed keeps access.
   for(const name of ['frame_users','frame_account_bindings'])if(tableExists(db,name))
    db.prepare(`INSERT OR IGNORE INTO frame_account_approvals SELECT lower(trim(email)),'approved',?,? FROM ${name}`).run(now(),now());
  }
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function createApprovals(db,{ownerEmail='',now=Date.now}={}){
 ensureApprovals(db,now);
 const owner=ownerEmail.trim().toLowerCase(),read=db.prepare('SELECT status FROM frame_account_approvals WHERE email=?');
 return {
  status:email=>read.get(email)?.status,
  approved:email=>email===owner||read.get(email)?.status==='approved',
  // A declined account stays declined; asking again does not reopen it.
  request(email){db.prepare("INSERT OR IGNORE INTO frame_account_approvals VALUES(?,'pending',?,NULL)").run(email,now());},
  waiting:()=>db.prepare("SELECT count(*) n FROM frame_account_approvals WHERE status='pending'").get().n,
  list:()=>db.prepare("SELECT email,status,requested_at requestedAt,decided_at decidedAt FROM frame_account_approvals WHERE status<>'approved' ORDER BY status DESC,requested_at DESC LIMIT 500").all(),
  decide(actor,email,decision){
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw Object.assign(Error('Enter a valid user email.'),{statusCode:400});
   if(!['approved','declined'].includes(decision))throw Object.assign(Error('Choose approve or decline.'),{statusCode:400});
   email=email.trim().toLowerCase();
   if(email===owner)throw Object.assign(Error('The owner account always has access.'),{statusCode:400});
   if(!read.get(email))throw Object.assign(Error('That person has not asked to use Kino Lantern.'),{statusCode:404});
   const at=now();db.exec('BEGIN IMMEDIATE');
   try{
    db.prepare('UPDATE frame_account_approvals SET status=?,decided_at=? WHERE email=?').run(decision,at,email);
    let affected=0;
    if(decision==='declined'){
     db.prepare('DELETE FROM frame_session_activity WHERE token_hash IN (SELECT token_hash FROM frame_account_sessions WHERE email=?)').run(email);
     affected=db.prepare('DELETE FROM frame_account_sessions WHERE email=?').run(email).changes;
    }
    db.prepare('INSERT INTO frame_admin_audit(actor,action,subject,affected,created_at) VALUES(?,?,?,?,?)').run(actor,'account-'+decision,email,affected,at);
    db.exec('COMMIT');return {email,status:decision};
   }catch(error){db.exec('ROLLBACK');throw error;}
  },
 };
}
