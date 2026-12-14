// Three membership levels. General members see only films offered by streaming services. Family & friends also
// see and play the home library. Administrators manage the site; the owner is always an administrator.
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
export const levels=['general','family','admin'];
const tableExists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const fail=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});

export function ensureMembership(db,{grantsPath,now=Date.now}={}){
 if(tableExists(db,'frame_membership'))return;
 // People who could already stream the home library keep it; everybody else starts as a general member.
 let granted=[];
 if(grantsPath&&existsSync(grantsPath)){
  const grants=new DatabaseSync(grantsPath,{readOnly:true});
  try{if(tableExists(grants,'streaming_grants'))granted=grants.prepare('SELECT lower(trim(email)) email FROM streaming_grants').all().map(row=>row.email);}finally{grants.close();}
 }
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec("CREATE TABLE IF NOT EXISTS frame_membership(email TEXT PRIMARY KEY,level TEXT NOT NULL CHECK(level IN ('general','family','admin')),changed_at INTEGER NOT NULL)");
  for(const email of granted)db.prepare("INSERT OR IGNORE INTO frame_membership VALUES(?,'family',?)").run(email,now());
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
// Read-only check, also used by the separate playback process.
export function membershipLevel(db,email,owner){
 if(email===owner)return 'admin';
 if(!tableExists(db,'frame_membership'))return 'general';
 return db.prepare('SELECT level FROM frame_membership WHERE email=?').get(email)?.level??'general';
}
export function createMembership(db,{ownerEmail='',grantsPath,now=Date.now}={}){
 ensureMembership(db,{grantsPath,now});
 const owner=ownerEmail.trim().toLowerCase(),read=db.prepare('SELECT level FROM frame_membership WHERE email=?');
 const level=email=>email===owner?'admin':read.get(email)?.level??'general';
 return {
  level,
  isAdmin:email=>level(email)==='admin',
  homeLibrary:email=>level(email)!=='general',
  // Administrators cannot act on each other or on the owner; only the owner can.
  guard(actor,email){
   if(actor!==owner&&actor!==email&&typeof email==='string'&&level(email.trim().toLowerCase())==='admin')throw fail('Only the owner can change another administrator.',403);
  },
  set(actor,email,value){
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw fail('Enter a valid user email.');
   if(!levels.includes(value))throw fail('Choose a membership level.');
   email=email.trim().toLowerCase();
   if(email===owner)throw fail('The owner is always an administrator.');
   const before=level(email);
   if(actor!==owner&&(value==='admin'||before==='admin'))throw fail('Only the owner can add or remove administrators.',403);
   if(db.prepare('SELECT status FROM frame_account_approvals WHERE email=?').get(email)?.status==='declined')throw fail('Approve this account first.',409);
   if(before!==value){
    const at=now();db.exec('BEGIN IMMEDIATE');
    try{
     db.prepare('INSERT INTO frame_membership VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET level=excluded.level,changed_at=excluded.changed_at').run(email,value,at);
     db.prepare('INSERT INTO frame_admin_audit(actor,action,subject,affected,created_at) VALUES(?,?,?,0,?)').run(actor,'membership-'+value,email,at);
     db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
   }
   return {email,level:value};
  },
 };
}
