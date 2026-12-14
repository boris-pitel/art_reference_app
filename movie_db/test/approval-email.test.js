import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {ensureApprovals} from '../core/account-approvals.js';
import {createApprovalEmail} from '../core/approval-email.js';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';

function setup(t,options={}){
 const db=new DatabaseSync(':memory:');ensureApprovals(db);options.before?.(db);
 const sent=[],state={fail:false,at:Date.parse('2026-12-14T10:00:00Z')};
 const mail=createApprovalEmail(db,{ownerEmail:'owner@example.com',enabled:()=>true,origin:()=>'https://movies.example.com/',now:()=>state.at,deliver:async message=>{if(state.fail)throw Error('offline');await options.during?.(db);sent.push(message);},...options.settings});
 t.after(()=>{mail.close();db.close();});
 const ask=email=>db.prepare("INSERT INTO frame_account_approvals VALUES(?,'pending',0,NULL)").run(email);
 return {db,mail,sent,state,ask};
}
test('the owner gets one email per new person, with a link to the approval page',async t=>{
 const {mail,sent,ask}=setup(t,{before:db=>db.exec("INSERT INTO frame_account_approvals VALUES('earlier@example.com','pending',0,NULL)")});
 await mail.notify();assert.equal(sent.length,0,'requests from before the feature are not announced');
 ask('new<b>@example.com');await mail.notify();await mail.notify();
 assert.equal(sent.length,1);assert.equal(sent[0].to,'owner@example.com');assert.match(sent[0].subject,/new<b>@example.com wants to join/);
 assert.match(sent[0].text,/https:\/\/movies\.example\.com\/admin#users/);assert.ok(!sent[0].html.includes('<b>'));
});
test('a failed email is sent later, and people over the daily limit share one email the next day',async t=>{
 const {mail,sent,state,ask}=setup(t,{settings:{dailyLimit:2}}),log=t.mock.method(console,'error',()=>{});
 state.fail=true;ask('a@example.com');await mail.notify();assert.equal(sent.length,0);assert.equal(log.mock.callCount(),1);
 state.fail=false;ask('b@example.com');await mail.notify();assert.equal(sent.length,1);assert.match(sent[0].subject,/^2 people/);
 ask('c@example.com');await mail.notify();assert.equal(sent.length,2);
 for(let i=0;i<30;i++)ask(`fake${i}@example.com`);await mail.notify();assert.equal(sent.length,2);
 state.at+=86400001;await mail.notify();assert.equal(sent.length,3);assert.match(sent[2].subject,/^30 people/);assert.match(sent[2].text,/and 10 more/);
});
test('somebody who arrives while an email is being sent is announced too',async t=>{
 let first=true;const {mail,sent,ask}=setup(t,{during:db=>{if(first){first=false;db.exec("INSERT INTO frame_account_approvals VALUES('second@example.com','pending',1,NULL)");}}});
 ask('first@example.com');await mail.notify();
 assert.deepEqual(sent.map(message=>message.subject.split(' ')[0]),['first@example.com','second@example.com']);
});
test('the welcome email names no level or home library, and reports failure instead of throwing',async t=>{
 const {mail,sent,state}=setup(t),log=t.mock.method(console,'error',()=>{});
 assert.equal(await mail.approved('new@example.com'),true);assert.equal(sent[0].to,'new@example.com');assert.match(sent[0].text,/https:\/\/movies\.example\.com\/login/);
 assert.doesNotMatch(sent[0].subject+sent[0].text,/synology|home library|general|family|level/i);
 state.fail=true;assert.equal(await mail.approved('new@example.com'),false);assert.equal(log.mock.callCount(),1);
 const stuck=setup(t,{settings:{timeoutMs:10,deliver:()=>new Promise(()=>{})}});assert.equal(await stuck.mail.approved('new@example.com'),false);
});
test('a new sign-in triggers the email; a slow mail server does not delay it, and signing in again sends nothing more',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'approval-email-')),path=join(folder,'movies.sqlite');openDatabase(path).close();
 const sent=[];let release;const slow=new Promise(done=>{release=done;});
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},playbackEnabled:false,downloadWorker:false,intelligentSearch:{close(){}},
  accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},
  recommendationEmail:{config:{user:'site@example.com',appPassword:'x',fromName:'Kino Lantern'},transport:{async sendMail(message){sent.push(message);await slow;}}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 t.after(async()=>{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});});
 const post=(route,body,cookie)=>fetch(base+route,{method:'POST',headers:{'x-forwarded-for':'203.0.113.5','Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
 const confirm=async email=>(await post('/api/auth/confirm',{accessToken:email})).json(),owner=(await post('/api/auth/confirm',{accessToken:'owner@example.com'})).headers.get('set-cookie').split(';')[0];
 const decide=async decision=>(await post('/api/admin/accounts/decision',{email:'new@example.com',decision},owner)).json();
 await confirm('owner@example.com');assert.equal(sent.length,0);
 assert.equal((await confirm('new@example.com')).approvalRequired,true);assert.equal(sent.length,1);assert.deepEqual(sent[0].from,{name:'Kino Lantern',address:'site@example.com'});
 release();await new Promise(done=>setTimeout(done,20));await confirm('new@example.com');await new Promise(done=>setTimeout(done,20));assert.equal(sent.length,1);
 assert.equal((await decide('approved')).emailed,true);assert.equal(sent.length,2);assert.equal(sent[1].to,'new@example.com');
 assert.equal((await decide('approved')).emailed,undefined);assert.equal((await decide('declined')).emailed,undefined);assert.equal(sent.length,2);
});
