import {approveAccounts} from './support/approve.js';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';
import {openDatabase} from '../core/database.js';import {createApp} from '../server.js';import {createAccountProvider} from '../core/account-provider.js';
test('Frame accounts require verified binding, preserve old personal data, enforce private sessions and block public bypasses',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-accounts-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);db.exec("INSERT INTO movies(id,title) VALUES(1,'Old saved film');CREATE TABLE user_watchlist(user_id TEXT,movie_id INTEGER,added_at TEXT,PRIMARY KEY(user_id,movie_id));INSERT INTO user_watchlist VALUES('owner@example.com',1,'original-time')");db.close();let verifications=0;
 const user=email=>({id:email,email,providerId:'provider-'+email});
 const provider={async login(email,password){if(password!=='correct password')throw Object.assign(Error('Incorrect credentials'),{statusCode:400});return user(email);},async verifyEmail(){verifications++;return {verificationRequired:true,message:'Check email'};},async confirm(token){if(!token.startsWith('verified:'))throw Object.assign(Error('Invalid verification'),{statusCode:403});return user(token.slice(9));},async reset(token){return this.confirm(token);},async register(){return {message:'Check email'};},async recover(){return {message:'If account exists, check email'};}};
 approveAccounts(path,'wife@example.com','person@example.com');const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider},downloadWorker:false,intelligentSearch:{close(){}}});app.listen(0,'127.0.0.1');await once(app,'listening');const base=`http://127.0.0.1:${app.address().port}`;
 const call=(url,{method='GET',body,cookie,headers={}}={})=>fetch(base+url,{redirect:'manual',method,headers:{'x-forwarded-for':'203.0.113.10',...(body?{'Content-Type':'application/json',Origin:base}:{}),...(cookie?{Cookie:cookie}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 try{
  assert.equal((await call('/')).status,303);assert.equal((await call('/api/browse')).status,401);assert.equal((await call('/api/movies/1')).status,401);assert.equal((await call('/login')).status,200);
  assert.equal((await call('/api/browse',{headers:{'cf-access-authenticated-user-email':'owner@example.com'}})).status,401);
  const unbound=await call('/api/auth/login',{method:'POST',body:{email:'owner@example.com',password:'correct password'}});assert.equal((await unbound.json()).verificationRequired,true);assert.equal(unbound.headers.get('set-cookie'),null);assert.equal(verifications,1);
  const confirm=await call('/api/auth/confirm',{method:'POST',body:{accessToken:'verified:owner@example.com'}});assert.equal(confirm.status,200);const cookie=confirm.headers.get('set-cookie').split(';')[0];assert.match(confirm.headers.get('set-cookie'),/Secure/);
  const saved=await (await call('/api/watchlist',{cookie})).json();assert.equal(saved.items[0].movie_id,1);assert.equal(saved.items[0].added_at,'original-time');
  const login=await call('/api/auth/login',{method:'POST',body:{email:'owner@example.com',password:'correct password'}});assert.equal((await login.json()).signedIn,true);assert.equal(verifications,1);
  const wife=await call('/api/auth/confirm',{method:'POST',body:{accessToken:'verified:wife@example.com'}}),wifeCookie=wife.headers.get('set-cookie').split(';')[0];assert.deepEqual((await (await call('/api/watchlist',{cookie:wifeCookie})).json()).items,[]);
  assert.equal((await call('/api/downloads',{cookie:wifeCookie})).status,403);
  assert.equal((await call('/api/auth/login',{method:'POST',body:{email:'owner@example.com',password:'correct password'},headers:{Origin:'https://evil.example'}})).status,403);
  await call('/api/auth/logout',{method:'POST',body:{},cookie});assert.equal((await call('/api/watchlist',{cookie})).status,401);
  for(let i=0;i<10;i++)await call('/api/auth/login',{method:'POST',body:{email:'attack@example.com',password:'wrong'}});assert.equal((await call('/api/auth/login',{method:'POST',body:{email:'attack@example.com',password:'wrong'}})).status,429);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
test('provider validates email proof with Auth server before accepting AMR and refuses password-only confirmation',async()=>{
 const person={id:'person-1',email:'person@example.com',email_confirmed_at:'2026-11-01'};let passwordUpdates=0,proofRequests=0;
 const token=method=>'header.'+Buffer.from(JSON.stringify({sub:person.id,amr:[{method,timestamp:Date.now()/1000}]})).toString('base64url')+'.signature';
 const provider=createAccountProvider({url:'https://example.supabase.co',key:'sb_publishable_fixture',publicOrigin:'https://movies.example.com',fetcher:async(url,options)=>{if(url.pathname.endsWith('/user')){proofRequests++;if(options.method==='PUT')passwordUpdates++;return Response.json(person);}return Response.json({});}});
 await assert.rejects(provider.confirm(token('password')),{statusCode:403});assert.equal(proofRequests,1);
 assert.equal((await provider.confirm(token('otp'))).email,person.email);await provider.reset(token('recovery'),'new password');assert.equal(passwordUpdates,1);
 const denied=createAccountProvider({url:'https://example.supabase.co',key:'sb_publishable_fixture',publicOrigin:'https://movies.example.com',fetcher:async()=>Response.json({},{status:401})});await assert.rejects(denied.confirm(token('otp')));
 assert.throws(()=>createAccountProvider({url:'https://example.supabase.co',key:'sb_secret_fixture',publicOrigin:'https://movies.example.com'}));
});

test('recovery codes are verified before password changes and cannot reset another email',async()=>{
 const person={id:'recovery-user',email:'person@example.com',email_confirmed_at:'2026-11-01'};let updates=0;let otherEmail=false;
 const provider=createAccountProvider({url:'https://example.supabase.co',key:'sb_publishable_fixture',publicOrigin:'https://movies.example.com',fetcher:async(url,options)=>{
  if(url.pathname.endsWith('/verify')){const body=JSON.parse(options.body);assert.equal(body.type,'recovery');assert.equal(body.email,person.email);if(body.token!=='12345678')return Response.json({error:'invalid token'},{status:403});return Response.json({access_token:'recovery-session',user:{...person,email:otherEmail?'other@example.com':person.email}});}
  assert.equal(url.pathname,'/auth/v1/user');assert.equal(options.method,'PUT');assert.equal(options.headers.Authorization,'Bearer recovery-session');assert.equal(JSON.parse(options.body).password,'replacement password');updates++;return Response.json(person);
 }});
 await assert.rejects(provider.resetCode(person.email,'87654321','replacement password'),{statusCode:400,message:'That reset code is incorrect or has expired. Check the code in your newest email, or choose “Send another code”.'});assert.equal(updates,0);
 otherEmail=true;await assert.rejects(provider.resetCode(person.email,'12345678','replacement password'));assert.equal(updates,0);
 otherEmail=false;assert.equal((await provider.resetCode(person.email,'12345678','replacement password')).email,person.email);assert.equal(updates,1);
});

test('code reset rejects invalid requests and revokes previous Frame sessions on success',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-code-reset-')),path=join(folder,'movies.sqlite');openDatabase(path).close();
 const user={id:'person@example.com',email:'person@example.com',providerId:'person-1'};let resetCalls=0;
 const provider={async confirm(){return user;},async resetCode(email,code,password){resetCalls++;assert.equal(email,user.email);assert.equal(password,'replacement password');if(code!=='12345678')throw Object.assign(Error('Code invalid or expired'),{statusCode:400});return user;}};
 approveAccounts(path,'wife@example.com','person@example.com');const app=createApp(path,{accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider},downloadWorker:false,intelligentSearch:{close(){}}});app.listen(0,'127.0.0.1');await once(app,'listening');const base=`http://127.0.0.1:${app.address().port}`;
 const call=(route,body,cookie)=>fetch(base+route,{method:body?'POST':'GET',headers:{'x-forwarded-for':'203.0.113.12',...(body?{'Content-Type':'application/json',Origin:base}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
  const old=await call('/api/auth/confirm',{accessToken:'fixture'}),oldCookie=old.headers.get('set-cookie').split(';')[0];
  for(const body of [{email:user.email,code:'123',password:'replacement password'},{email:user.email,code:'12345678',password:'short'},{email:'bad',code:'12345678',password:'replacement password'}])assert.equal((await call('/api/auth/reset-code',body)).status,400);
  assert.equal(resetCalls,0);
  const failed=await call('/api/auth/reset-code',{email:user.email,code:'87654321',password:'replacement password'});assert.equal(failed.status,400);assert.equal(failed.headers.get('set-cookie'),null);assert.equal((await (await call('/api/auth/session',null,oldCookie)).json()).user.email,user.email);
  const reset=await call('/api/auth/reset-code',{email:user.email,code:'12345678',password:'replacement password'});assert.equal(reset.status,200);assert.equal((await reset.json()).signedIn,true);
  assert.equal((await (await call('/api/auth/session',null,oldCookie)).json()).user,null);
  const cookie=reset.headers.get('set-cookie').split(';')[0];assert.equal((await (await call('/api/auth/session',null,cookie)).json()).user.email,user.email);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});

test('recovery service outages and rate limits are not reported as incorrect codes',async()=>{
 for(const [status,expected] of [[429,429],[500,503]]){
  const provider=createAccountProvider({url:'https://example.supabase.co',key:'sb_publishable_fixture',publicOrigin:'https://movies.example.com',fetcher:async()=>Response.json({error:'service error'},{status})});
  await assert.rejects(provider.resetCode('person@example.com','12345678','replacement password'),error=>error.statusCode===expected&&!error.message.includes('incorrect'));
 }
});
