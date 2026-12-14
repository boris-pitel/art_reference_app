// Tells the owner by email that somebody is waiting for approval, and tells that person once they are approved.
// People who arrive close together, after a failed
// send or after the daily limit share one email, so fake sign-ups cannot flood the inbox and nobody is forgotten.
const DAY=86400000,LISTED=20;
const tableExists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function createApprovalEmail(db,{ownerEmail='',enabled,deliver,origin,now=Date.now,dailyLimit=10,retryMs=15*60000,timeoutMs=15000}={}){
 const page=path=>String(origin()||'').replace(/\/+$/,'')+path;
 const button=(link,label)=>`<p><a href="${escapeHtml(link)}" style="background:#222;color:#fff;padding:8px 14px;border-radius:4px;text-decoration:none">${label}</a></p>`;
 if(!tableExists(db,'frame_approval_notices')){
  db.exec('CREATE TABLE frame_approval_notices(email TEXT PRIMARY KEY,sent_at INTEGER NOT NULL)');
  // Requests from before this feature were already visible in Admin.
  db.prepare("INSERT INTO frame_approval_notices SELECT email,0 FROM frame_account_approvals WHERE status='pending'").run();
 }
 const unannounced=db.prepare("SELECT email FROM frame_account_approvals WHERE status='pending' AND email NOT IN (SELECT email FROM frame_approval_notices) ORDER BY requested_at,email");
 let sentAt=[],running=null,closed=false;
 async function send(){
  const people=unannounced.all().map(row=>row.email);if(!people.length||!ownerEmail||!enabled())return false;
  sentAt=sentAt.filter(at=>at>now()-DAY);if(sentAt.length>=dailyLimit)return false;
  const link=page('/admin#users'),listed=people.slice(0,LISTED),more=people.length-listed.length;
  const subject=people.length===1?`${people[0]} wants to join Kino Lantern`:`${people.length} people want to join Kino Lantern`;
  const intro=people.length===1?'A new person confirmed their email and is waiting for your approval:':'New people confirmed their email and are waiting for your approval:';
  const lines=[...listed,...(more?[`and ${more} more`]:[])],outro='They cannot see anything until you approve them.';
  await deliver({to:ownerEmail,subject,text:[intro,'',...lines,'',outro,'',`Approve or decline: ${link}`].join('\n'),
   html:`<div style="font-family:Georgia,serif;max-width:560px;color:#222"><p>${intro}</p><ul>${lines.map(line=>`<li>${escapeHtml(line)}</li>`).join('')}</ul><p style="color:#666">${outro}</p>${button(link,'Approve or decline')}</div>`});
  sentAt.push(now());if(closed)return false;
  // Only people who are still waiting: somebody deleted meanwhile must not leave a trace here.
  for(const email of people)db.prepare("INSERT OR REPLACE INTO frame_approval_notices SELECT email,? FROM frame_account_approvals WHERE email=?").run(now(),email);
  return true;
 }
 // Never throws and never delays the person signing up.
 function notify(){
  if(closed)return Promise.resolve();
  return running??=Promise.resolve().then(async()=>{
   // Somebody may arrive while an email is being sent, so look again after each one.
   while(!closed&&await send());
  }).catch(error=>console.error('Approval email failed:',error.message)).finally(()=>{running=null;});
 }
 // Answers whether the email went out, so the administrator can tell the person another way if it did not.
 async function approved(email){
  let timer;
  try{
   if(!enabled())return false;
   const link=page('/login'),text='Your account was approved. You can now sign in to Kino Lantern with your email and password.';
   await Promise.race([deliver({to:email,subject:'Welcome to Kino Lantern',text:`${text}\n\nSign in: ${link}`,
    html:`<div style="font-family:Georgia,serif;max-width:560px;color:#222"><p>${text}</p>${button(link,'Sign in')}</div>`}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The mail server did not answer in time.')),timeoutMs);})]);
   return true;
  }catch(error){console.error('Welcome email failed:',error.message);return false;}finally{clearTimeout(timer);}
 }
 const timer=setInterval(notify,retryMs);timer.unref();
 return {notify,approved,close(){closed=true;clearInterval(timer);}};
}
