import {approveAccounts} from './support/approve.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {createAccountSessions} from '../core/account-sessions.js';

test('legacy sessions keep their expiry, gain truthful last-seen tracking, and survive sign-out in user history',()=>{
 const db=new DatabaseSync(':memory:'),value='a'.repeat(43),key=createHash('sha256').update(value).digest('hex');let at=100000;
 db.exec('CREATE TABLE frame_account_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL)');
 db.prepare('INSERT INTO frame_account_sessions VALUES(?,?,?,?)').run(key,'person@example.com',1000,999999);
 const sessions=createAccountSessions(db,{now:()=>at}),request={headers:{cookie:'frame_session='+value}};
 assert.equal(db.prepare('PRAGMA table_info(frame_account_sessions)').all().length,4);
 assert.equal(db.prepare('SELECT count(*) n FROM frame_session_activity').get().n,0);
 assert.equal(db.prepare('SELECT last_sign_in_at FROM frame_users').get().last_sign_in_at,1000);
 assert.equal(sessions.identify(request).email,'person@example.com');
 assert.equal(db.prepare('SELECT last_seen_at FROM frame_session_activity').get().last_seen_at,at);
 at+=30000;sessions.identify(request);assert.equal(db.prepare('SELECT last_seen_at FROM frame_session_activity').get().last_seen_at,100000);
 at+=30001;sessions.identify(request);assert.equal(db.prepare('SELECT last_seen_at FROM frame_session_activity').get().last_seen_at,at);
 assert.equal(db.prepare('SELECT expires_at FROM frame_account_sessions').get().expires_at,999999);
 sessions.revoke(request);assert.equal(sessions.identify(request),null);assert.equal(db.prepare('SELECT last_sign_in_at FROM frame_users').get().last_sign_in_at,1000);
 db.close();
});

test('admin requires owner authentication, limits exposed data, records successful usage and audits Frame-only revocation',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-admin-')),path=join(folder,'movies.sqlite');
 const db=openDatabase(path);db.exec("INSERT INTO movies(id,title) VALUES(1,'Private fixture title')");db.close();
 mkdirSync(join(folder,'subtitles/opensubtitles'),{recursive:true});
 writeFileSync(join(folder,'subtitles/opensubtitles/catalogue-import-status.json'),JSON.stringify({state:'quota-reached',remaining:50,pending:0,totals:{indexed:20},quota:{remaining:0,requests:2000,secret:'DO-NOT-EXPOSE'},credentials:'DO-NOT-EXPOSE'}));
 const provider={async confirm(token){return {email:token,providerId:'id-'+token};}};
 approveAccounts(path,'person@example.com');const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider},downloadWorker:false,intelligentSearch:{close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,{cookie,body,origin=base,headers={}}={})=>fetch(base+route,{redirect:'manual',method:body?'POST':'GET',headers:{'x-forwarded-for':'203.0.113.9',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 const signIn=async email=>{const response=await call('/api/auth/confirm',{body:{accessToken:email}});assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];};
 try{
  assert.equal((await call('/admin')).status,303);assert.equal((await call('/api/admin/users')).status,401);
  assert.equal((await call('/api/admin/downloads-authorize')).status,401);
  const owner=await signIn('owner@example.com'),person=await signIn('person@example.com');
  assert.equal((await call('/api/admin/downloads-authorize',{cookie:person})).status,403);
  assert.equal((await call('/api/admin/downloads-authorize',{cookie:owner})).status,204);
  assert.equal((await call('/api/admin/windows-download-movie?id=1',{cookie:person})).status,403);
  assert.equal((await call('/api/admin/windows-download-movie?id=1',{cookie:owner})).status,409);
  assert.deepEqual(await(await call('/api/admin/access',{cookie:person})).json(),{canAdmin:false});
  assert.equal((await call('/admin',{cookie:person})).status,403);
  for(const route of ['users','overview','activity','audit'])assert.equal((await call('/api/admin/'+route,{cookie:person,headers:{'cf-access-authenticated-user-email':'owner@example.com'}})).status,403);
  const overview=await(await call('/api/admin/overview',{cookie:owner})).json();assert.equal(overview.signedInUsers,2);assert.equal(overview.subtitleImport.indexed,20);assert.ok(!JSON.stringify(overview).includes('DO-NOT-EXPOSE'));
  assert.equal((await call('/admin',{cookie:owner})).status,200);
  await call('/api/browse',{cookie:person});
  await call('/api/watchlist/1',{cookie:person,body:{}}); // POST is rejected, not logged as a successful change.
  const activity=await(await call('/api/admin/activity?email=person%40example.com',{cookie:owner})).json();
  assert.ok(activity.activity.some(row=>row.kind==='browse'&&row.count===1));assert.ok(!activity.activity.some(row=>row.kind==='watchlist-change'));
  assert.ok(!JSON.stringify(activity).includes('Private fixture title'));
  const users=await(await call('/api/admin/users?q=person',{cookie:owner})).json();assert.equal(users.users.length,1);assert.equal(users.users[0].email,'person@example.com');assert.equal(users.users[0].validSessions,1);assert.ok(!JSON.stringify(users).includes('token_hash'));
  assert.equal((await call('/api/admin/sessions/revoke',{cookie:person,body:{email:'owner@example.com'}})).status,403);
  assert.equal((await call('/api/admin/sessions/revoke',{cookie:owner,origin:'https://evil.example',body:{email:'person@example.com'}})).status,403);
  assert.equal((await call('/api/admin/sessions/revoke',{cookie:owner,body:{email:'invalid'}})).status,400);
  const revoked=await(await call('/api/admin/sessions/revoke',{cookie:owner,body:{email:'person@example.com'}})).json();assert.equal(revoked.affected,1);
  assert.equal((await call('/api/watchlist',{cookie:person})).status,401);assert.equal((await call('/api/admin/users',{cookie:owner})).status,200);
  const audit=await(await call('/api/admin/audit',{cookie:owner})).json();assert.equal(audit.events.length,1);assert.equal(audit.events[0].actor,'owner@example.com');assert.equal(audit.events[0].subject,'person@example.com');
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
