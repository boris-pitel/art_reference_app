// Friendships between Frame accounts. People see each other's address only after a request is accepted,
// and nothing a requester can see reveals whether an address has a Frame account or declined.
const DAY=86400000;
const fail=(message,statusCode)=>Object.assign(Error(message),{statusCode});
const tableExists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
function ensureFriends(db,approved,now){
 if(tableExists(db,'frame_friends'))return;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec(`CREATE TABLE IF NOT EXISTS frame_friends(requester TEXT NOT NULL,recipient TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined')),
   withdrawn INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,decided_at INTEGER,PRIMARY KEY(requester,recipient));
   CREATE INDEX IF NOT EXISTS frame_friends_recipient ON frame_friends(recipient,status);`);
  // People who already emailed each other a recommendation know each other's address, so they start as friends.
  if(tableExists(db,'frame_recommendation_emails'))
   for(const {a,b} of db.prepare('SELECT DISTINCT min(sender,recipient) a,max(sender,recipient) b FROM frame_recommendation_emails WHERE sender<>recipient').all())
    if(approved(a)&&approved(b))db.prepare("INSERT OR IGNORE INTO frame_friends VALUES(?,?,'accepted',0,?,?)").run(a,b,now(),now());
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function createFriends(db,{approved=()=>true,now=Date.now,dailyLimit=10,sendEmail=async()=>false}={}){
 ensureFriends(db,approved,now);
 if(!db.prepare('PRAGMA table_info(frame_friends)').all().some(column=>column.name==='emailed_at'))db.exec('ALTER TABLE frame_friends ADD COLUMN emailed_at INTEGER');
 // One email per request, only to members. It runs on its own, so neither the answer nor its speed tells the sender anything.
 async function announce(me,other){
  if(!approved(other)||!db.prepare("UPDATE frame_friends SET emailed_at=? WHERE requester=? AND recipient=? AND status='pending' AND withdrawn=0 AND emailed_at IS NULL").run(now(),me,other).changes)return;
  let sent=false;
  try{sent=await sendEmail(me,other);}catch(error){console.error('Friend request email failed:',error.message);}
  // Asking again later may try once more.
  if(!sent)try{db.prepare('UPDATE frame_friends SET emailed_at=NULL WHERE requester=? AND recipient=?').run(me,other);}catch{/* The site is closing. */}
 }
 const normal=email=>email.trim().toLowerCase();
 const row=db.prepare('SELECT * FROM frame_friends WHERE requester=? AND recipient=?');
 const friendRows=db.prepare("SELECT CASE WHEN requester=? THEN recipient ELSE requester END email,decided_at since FROM frame_friends WHERE status='accepted' AND (requester=? OR recipient=?) ORDER BY 1");
 const incomingRows=db.prepare("SELECT requester email,created_at at FROM frame_friends WHERE recipient=? AND status='pending' AND withdrawn=0 ORDER BY created_at DESC");
 const list=me=>friendRows.all(me,me,me).filter(friend=>approved(friend.email));
 const incoming=me=>incomingRows.all(me).filter(request=>approved(request.email));
 function accept(requester,me){
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare("UPDATE frame_friends SET status='accepted',withdrawn=0,decided_at=? WHERE requester=? AND recipient=?").run(now(),requester,me);
   db.prepare('DELETE FROM frame_friends WHERE requester=? AND recipient=?').run(me,requester);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 const actions={
  request(me,other){
   if(other===me)throw fail('That is your own email address.',400);
   if(list(me).some(friend=>friend.email===other))return {message:`You and ${other} are already friends.`};
   const theirs=row.get(other,me);
   // They asked first (even if declined earlier), so both people now agree.
   if(theirs&&theirs.status!=='accepted'&&!theirs.withdrawn&&approved(other)){accept(other,me);return {message:`You and ${other} are now friends.`};}
   const mine=row.get(me,other);
   if(theirs?.status!=='accepted'&&(!mine||mine.withdrawn)){
    if(db.prepare('SELECT count(*) n FROM frame_friends WHERE requester=? AND created_at>?').get(me,now()-DAY).n>=dailyLimit)throw fail(`You can send up to ${dailyLimit} friend requests a day. Please try again tomorrow.`,429);
    // A withdrawn request keeps its earlier answer, so asking again cannot get around a decline.
    db.prepare("INSERT INTO frame_friends(requester,recipient,status,withdrawn,created_at) VALUES(?,?,'pending',0,?) ON CONFLICT DO UPDATE SET withdrawn=0,created_at=excluded.created_at").run(me,other,now());
    setImmediate(()=>announce(me,other).catch(error=>console.error('Friend request email failed:',error.message)));
   }
   return {message:`Request saved. If ${other} uses Kino Lantern, they will get an email and see it on their Friends page.`};
  },
  accept(me,other){
   if(!incoming(me).some(request=>request.email===other))throw fail('That friend request is no longer available.',404);
   accept(other,me);return {message:`You and ${other} are now friends.`};
  },
  decline(me,other){
   if(!incoming(me).some(request=>request.email===other))throw fail('That friend request is no longer available.',404);
   db.prepare("UPDATE frame_friends SET status='declined',decided_at=? WHERE requester=? AND recipient=?").run(now(),other,me);
   return {message:'Request declined. They are not told.'};
  },
  withdraw(me,other){
   db.prepare("UPDATE frame_friends SET withdrawn=1 WHERE requester=? AND recipient=? AND status<>'accepted'").run(me,other);
   return {message:'Request withdrawn.'};
  },
  remove(me,other){
   db.prepare("DELETE FROM frame_friends WHERE status='accepted' AND ((requester=? AND recipient=?) OR (requester=? AND recipient=?))").run(me,other,other,me);
   return {message:`${other} is no longer your friend.`};
  },
 };
 return {
  emails:me=>list(normal(me)).map(friend=>friend.email),
  waiting:me=>incoming(normal(me)).length,
  overview(me){me=normal(me);return {friends:list(me),incoming:incoming(me),
   // Declined requests still look unanswered to the person who sent them.
   outgoing:db.prepare("SELECT recipient email,created_at at FROM frame_friends WHERE requester=? AND status<>'accepted' AND withdrawn=0 ORDER BY created_at DESC").all(me)};},
  act(me,action,email){
   if(!Object.hasOwn(actions,action))throw fail('Unknown friends action.',404);
   if(typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))throw fail('Enter a valid email address.',400);
   return actions[action](normal(me),normal(email));
  },
 };
}
