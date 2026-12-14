import {ensureMembership} from '../core/membership.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {ensureApprovals} from '../core/account-approvals.js';
import {createAiUsage} from '../core/ai-usage.js';
import {clientAddress} from '../core/client-address.js';
import {isPrivateAddress,publicFetch,publicLookup} from '../core/public-fetch.js';
import {checkArticle} from '../core/critiques.js';

async function fixture(run,options={},prepare){
 const folder=mkdtempSync(join(tmpdir(),'frame-security-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 db.exec("INSERT INTO movies(id,title,year) VALUES(1,'Stalker',1979)");prepare?.(db);db.close();
 const provider={async login(email,password){if(password!=='correct password')throw Object.assign(Error('Email or password is incorrect.'),{statusCode:400});return {email,providerId:'id-'+email};},
  async confirm(email){return {email,providerId:'id-'+email};},async verifyEmail(){return {verificationRequired:true,message:'Check email'};}};
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider},downloadWorker:false,intelligentSearch:{close(){}},...options});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,{cookie,body,ip='203.0.113.5',method=body?'POST':'GET'}={})=>fetch(base+route,{redirect:'manual',method,headers:{'x-forwarded-for':ip,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:base}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const confirm=(email,ip)=>call('/api/auth/confirm',{body:{accessToken:email},ip}),cookieOf=response=>response.headers.get('set-cookie')?.split(';')[0];
 try{await run({call,confirm,cookieOf,path});}finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
}

test('a new account waits for the owner, learns nothing meanwhile, and can be approved, declined and removed',()=>fixture(async({call,confirm,cookieOf})=>{
 const owner=cookieOf(await confirm('owner@example.com')),old=cookieOf(await confirm('old@example.com'));assert.ok(owner);assert.ok(old,'existing users keep access');
 const stranger=await confirm('stranger@example.com'),answer=await stranger.json();
 assert.equal(answer.approvalRequired,true);assert.equal(answer.signedIn,undefined);assert.equal(cookieOf(stranger),undefined);
 const password=await call('/api/auth/login',{body:{email:'stranger@example.com',password:'correct password'}});assert.equal((await password.json()).approvalRequired,true);assert.equal(cookieOf(password),undefined);
 assert.deepEqual(await(await call('/api/admin/access',{cookie:owner})).json(),{canAdmin:true,waitingAccounts:1});
 assert.deepEqual(await(await call('/api/admin/access',{cookie:old})).json(),{canAdmin:false});
 let people=await(await call('/api/admin/users',{cookie:owner})).json();
 assert.deepEqual(people.requests.map(r=>[r.email,r.status]),[['stranger@example.com','pending']]);assert.ok(!people.users.some(u=>u.email==='stranger@example.com'));
 const decide=(cookie,email,decision)=>call('/api/admin/accounts/decision',{cookie,body:{email,decision}});
 assert.equal((await decide(old,'stranger@example.com','approved')).status,403);assert.equal((await decide(undefined,'stranger@example.com','approved')).status,401);
 assert.equal((await decide(owner,'nobody@example.com','approved')).status,404);assert.equal((await decide(owner,'owner@example.com','declined')).status,400);assert.equal((await decide(owner,'old@example.com','x')).status,400);
 assert.equal((await decide(owner,'stranger@example.com','approved')).status,200);
 const cookie=cookieOf(await confirm('stranger@example.com'));assert.equal((await call('/api/watchlist',{cookie})).status,200);
 assert.equal((await decide(owner,'stranger@example.com','declined')).status,200);assert.equal((await call('/api/watchlist',{cookie})).status,401);
 assert.equal((await(await confirm('stranger@example.com')).json()).approvalRequired,true);
 people=await(await call('/api/admin/users',{cookie:owner})).json();assert.equal(people.requests[0].status,'declined');
 assert.equal((await call('/api/watchlist',{cookie:old})).status,200);
},{},db=>{db.exec("CREATE TABLE frame_account_bindings(email TEXT PRIMARY KEY,provider_id TEXT NOT NULL,verified_at INTEGER NOT NULL);INSERT INTO frame_account_bindings VALUES('old@example.com','id-old@example.com',1)");}));

test('accounts waiting for approval are not offered as, or accepted as, email recipients',()=>{
 const sent=[];return fixture(async({call,confirm,cookieOf})=>{
  await confirm('stranger@example.com');const old=cookieOf(await confirm('old@example.com'));
  assert.ok(!JSON.stringify(await(await call('/api/recommendations/email-recipients',{cookie:old})).json()).includes('stranger'));
  assert.equal((await call('/api/recommendations/1/email',{cookie:old,body:{to:'stranger@example.com'}})).status,400);assert.ok(sent.every(message=>message.to==='owner@example.com'));
 },{recommendationEmail:{config:{user:'a@example.com',appPassword:'x',fromName:'Frame'},transport:{async sendMail(m){sent.push(m);}}}},db=>{ensureApprovals(db);db.exec("INSERT INTO frame_account_approvals VALUES('old@example.com','approved',0,0)");ensureMembership(db);db.exec("INSERT INTO frame_membership VALUES('old@example.com','family',0)");});
});

test('one visitor’s failed sign-ins do not lock out other visitors or the account owner',()=>fixture(async({call,confirm})=>{
 const login=(email,password,ip)=>call('/api/auth/login',{body:{email,password},ip});await confirm('owner@example.com','198.51.100.1');
 for(let i=0;i<10;i++)assert.equal((await login('owner@example.com','wrong','203.0.113.66')).status,400);
 assert.equal((await login('owner@example.com','wrong','203.0.113.66')).status,429);
 assert.equal((await(await login('owner@example.com','correct password','198.51.100.1')).json()).signedIn,true);
 for(let i=0;i<70;i++)await login(`x${i}@example.com`,'wrong','203.0.113.66');
 assert.equal((await login('fresh@example.com','wrong','203.0.113.66')).status,429);assert.equal((await confirm('owner@example.com','198.51.100.1')).status,200);
}));

test('the forwarded address is trusted only from the gateway tunnel, and IPv6 visitors are grouped by /64',()=>{
 const req=(remoteAddress,forwarded)=>({socket:{remoteAddress},headers:forwarded?{'x-forwarded-for':forwarded}:{}});
 assert.equal(clientAddress(req('127.0.0.1','203.0.113.7')),'203.0.113.7');assert.equal(clientAddress(req('127.0.0.1','1.1.1.1, 203.0.113.7')),'203.0.113.7');
 assert.equal(clientAddress(req('203.0.113.9','198.51.100.1')),'203.0.113.9');assert.equal(clientAddress(req('127.0.0.1','nonsense')),'127.0.0.1');
 assert.equal(clientAddress(req('127.0.0.1','2001:db8:1:2:aaaa::1')),clientAddress(req('127.0.0.1','2001:db8:1:2:ffff:0:0:9')));
 assert.notEqual(clientAddress(req('127.0.0.1','2001:db8:1:2::1')),clientAddress(req('127.0.0.1','2001:db8:1:3::1')));
});

test('paid AI requests have a daily limit per person, also when sent in parallel',async()=>{
 const db=new DatabaseSync(':memory:');let at=Date.parse('2026-12-13T10:00:00Z'),calls=0;
 const usage=createAiUsage(db,{ownerEmail:'owner@example.com',now:()=>at,dailyLimit:3,ownerDailyLimit:5}),ask=email=>usage.spend(email,async()=>{calls++;return 'ok';});
 const results=await Promise.allSettled(Array.from({length:6},()=>ask('a@example.com')));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,3);assert.equal(results.at(-1).reason.statusCode,429);assert.equal(calls,3);
 for(let i=0;i<5;i++)await ask('owner@example.com');await assert.rejects(ask('owner@example.com'),{statusCode:429});
 at+=86400000;assert.equal(await ask('a@example.com'),'ok');
 for(let i=0;i<9;i++)await assert.rejects(usage.spend('b@example.com',async()=>{throw Object.assign(Error('busy'),{statusCode:429});}),/busy/);assert.equal(await ask('b@example.com'),'ok');
 db.close();
});

test('the critic search stops at the daily limit',()=>{
 let searches=0;return fixture(async({call,confirm,cookieOf})=>{
  const cookie=cookieOf(await confirm('owner@example.com')),search=()=>call('/api/movies/1/critiques',{cookie,body:{}});
  assert.equal((await search()).status,200);assert.equal((await search()).status,200);const refused=await search();assert.equal(refused.status,429);assert.match((await refused.json()).error,/2 AI requests/);assert.equal(searches,2);
 },{aiUsage:{ownerDailyLimit:2},critiqueFinder:async()=>{searches++;return {searchedAt:'2026-12-13',articles:[]};}});
});

test('private, reserved and tunnelled addresses are refused',()=>{
 for(const address of ['127.0.0.1','10.0.0.1','192.168.1.14','198.18.0.1','0.0.0.0','255.255.255.255','::1','::','::ffff:7f00:1','::ffff:10.0.0.1','64:ff9b::7f00:1','2002:7f00:1::','fd00::1','fe80::1','not an address'])assert.equal(isPrivateAddress(address),true,address);
 for(const address of ['93.184.216.34','8.8.8.8','2606:4700::1111'])assert.equal(isPrivateAddress(address),false,address);
});

test('a name that turns private after the check never reaches the home network',async()=>{
 let hits=0;const server=createServer((req,res)=>{hits++;res.end('Stalker');});server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const rebound=(host,options,callback)=>callback(null,[{address:'127.0.0.1',family:4}]),url=`http://rebind.example.com:${server.address().port}/`;
  await assert.rejects(publicFetch(url,{resolve:rebound}),{code:'EPRIVATE'});
  await assert.rejects(publicFetch(url,{resolve:(h,o,cb)=>cb(null,[{address:'93.184.216.34',family:4},{address:'10.0.0.1',family:4}])}),{code:'EPRIVATE'});
  await assert.rejects(publicFetch(`http://127.0.0.1:${server.address().port}/`),/public web/);
  const result=await checkArticle({url:'http://rebind.example.com/a',titleInArticle:''},{title:'Stalker'},{resolveHost:async()=>[{address:'93.184.216.34'}],request:(u,o)=>publicFetch(u,{...o,resolve:rebound})});
  assert.equal(result.status,'missing');assert.equal(hits,0);
 }finally{server.close();}
});

test('the connection uses exactly the address that was checked',()=>{
 let lookups=0;const resolve=(h,o,cb)=>{lookups++;cb(null,[{address:'93.184.216.34',family:4}]);};
 publicLookup(resolve)('example.com',{},(error,address,family)=>assert.deepEqual([error,address,family],[null,'93.184.216.34',4]));
 publicLookup(resolve)('example.com',{all:true},(error,list)=>assert.deepEqual(list,[{address:'93.184.216.34',family:4}]));assert.equal(lookups,2);
});
