import {approveAccounts} from './support/approve.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createFriends} from '../core/friends.js';
import {createFriendEmail} from '../core/friend-email.js';
import {createApp} from '../server.js';

const A='alice@example.com',B='bob@example.com',C='carol@example.com',GHOST='nobody@example.com';
function setup(options={}){const db=new DatabaseSync(':memory:'),members=new Set([A,B,C]);return {members,friends:createFriends(db,{approved:email=>members.has(email),...options})};}
const plain=value=>JSON.parse(JSON.stringify(value));

test('a friendship needs both people and ends for both',()=>{
 const {friends}=setup();friends.act(A,'request',' Bob@Example.com ');
 assert.deepEqual(friends.emails(A),[]);assert.equal(friends.waiting(B),1);assert.equal(friends.overview(B).incoming[0].email,A);
 assert.throws(()=>friends.act(A,'accept',B),{statusCode:404},'the sender cannot accept their own request');
 assert.throws(()=>friends.act(C,'accept',A),{statusCode:404});
 friends.act(B,'accept',A);assert.deepEqual([friends.emails(A),friends.emails(B),friends.emails(C)],[[B],[A],[]]);assert.equal(friends.waiting(B),0);
 friends.act(B,'remove',A);assert.deepEqual([friends.emails(A),friends.emails(B)],[[],[]]);
});
test('the sender cannot tell a member, a stranger and a refusal apart',()=>{
 const {friends}=setup({now:()=>5}),same=email=>friends.act(A,'request',email).message.replace(email,'X');
 assert.equal(same(B),same(GHOST));friends.act(B,'decline',A);assert.equal(same(B),same(GHOST));
 const [x,y]=plain(friends.overview(A).outgoing);assert.deepEqual({...x,email:0},{...y,email:0});
});
test('asking again after a decline does not bother the person, but they can change their mind',()=>{
 const {friends}=setup();friends.act(A,'request',B);friends.act(B,'decline',A);
 friends.act(A,'request',B);assert.equal(friends.waiting(B),0);
 friends.act(A,'withdraw',B);assert.equal(friends.overview(A).outgoing.length,0);friends.act(A,'request',B);assert.equal(friends.waiting(B),0);
 friends.act(B,'request',A);assert.deepEqual(friends.emails(A),[B]);
});
test('crossed requests make friends, a withdrawn request does not',()=>{
 const {friends}=setup();friends.act(A,'request',B);friends.act(A,'withdraw',B);assert.equal(friends.waiting(B),0);
 friends.act(B,'request',A);assert.deepEqual(friends.emails(A),[]);friends.act(A,'accept',B);
 assert.deepEqual(friends.emails(B),[A]);assert.deepEqual([friends.overview(A).outgoing,friends.overview(B).outgoing],[[],[]]);
});
test('people without access are hidden, and bad input and too many requests are refused',()=>{
 const {friends,members}=setup({dailyLimit:2});friends.act(A,'request',B);friends.act(B,'accept',A);members.delete(A);assert.deepEqual(friends.emails(B),[]);
 members.add(A);friends.act(C,'request',A);members.delete(C);assert.equal(friends.waiting(A),0);assert.throws(()=>friends.act(A,'accept',C),{statusCode:404});
 for(const bad of [undefined,7,'x','a b@example.com','x'.repeat(260)+'@e.com'])assert.throws(()=>friends.act(A,'request',bad),{statusCode:400});
 assert.throws(()=>friends.act(A,'request',A),{statusCode:400});assert.throws(()=>friends.act(A,'constructor',B),{statusCode:404});
 friends.act(A,'request','x1@example.com');assert.throws(()=>friends.act(A,'request','x2@example.com'),{statusCode:429});
});
test('people who already emailed recommendations start as friends, once',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE frame_recommendation_emails(sender TEXT,recipient TEXT)');
 for(const pair of [[A,B],[A,B],[B,A],[A,GHOST]])db.prepare('INSERT INTO frame_recommendation_emails VALUES(?,?)').run(...pair);
 const approved=email=>email!==GHOST;let friends=createFriends(db,{approved});assert.deepEqual([friends.emails(A),friends.emails(B)],[[B],[A]]);
 friends.act(A,'remove',B);friends=createFriends(db,{approved});assert.deepEqual(friends.emails(A),[]);
});
test('the Friends page and API need sign-in, and requests show in the menu',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-friends-')),path=join(folder,'movies.sqlite');openDatabase(path).close();approveAccounts(path,A,B);
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false,intelligentSearch:{close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,cookie,body,origin=base)=>fetch(base+route,{redirect:'manual',method:body?'POST':'GET',headers:{'x-forwarded-for':'203.0.113.5',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const login=async email=>(await call('/api/auth/confirm',null,{accessToken:email})).headers.get('set-cookie').split(';')[0];
 try{
  assert.equal((await call('/api/friends')).status,401);assert.equal((await call('/friends')).status,303);assert.equal((await call('/api/friends/request',null,{email:B})).status,401);
  const alice=await login(A),bob=await login(B);
  assert.ok(!JSON.stringify(await(await call('/api/friends',alice)).json()).includes(B),'other accounts are never suggested');
  assert.equal((await call('/api/friends/request',alice,{email:B},'https://evil.example')).status,403);assert.equal((await call('/api/friends/accept',alice)).status,405);
  assert.equal((await(await call('/api/friends/request',alice,{email:B})).json()).outgoing.length,1);
  for(const page of ['/','/friends'])assert.match(await(await call(page,bob)).text(),/Friends · 1 request</);
  assert.match(await(await call('/friends',alice)).text(),/href="\/friends" aria-current="page">Friends</);
  assert.deepEqual((await(await call('/api/friends/accept',bob,{email:A})).json()).friends.map(f=>f.email),[A]);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
test('a member gets one email about a friend request; strangers and people who declined get none',async()=>{
 const sent=[],settle=()=>new Promise(done=>setTimeout(done,10));let broken=false;
 const {friends}=setup({sendEmail:async(from,to)=>{if(broken)throw Error('offline');sent.push([from,to]);return true;}}),log=console.error;
 const ask=async(from,to)=>{friends.act(from,'request',to);await settle();};
 await ask(A,GHOST);assert.deepEqual(sent,[]);
 await ask(A,B);await ask(A,B);friends.act(A,'withdraw',B);await ask(A,B);assert.deepEqual(sent,[[A,B]],'repeating a request does not send it again');
 friends.act(B,'decline',A);friends.act(A,'withdraw',B);await ask(A,B);assert.equal(sent.length,1);
 broken=true;console.error=()=>{};try{await ask(A,C);}finally{console.error=log;}assert.equal(friends.waiting(C),1,'the request stays even if the email fails');
 broken=false;friends.act(A,'withdraw',C);await ask(A,C);assert.deepEqual(sent.at(-1),[A,C]);
 await ask(C,A);assert.equal(sent.length,2,'answering with a request makes friends without another email');
});
test('the friend request email names the sender safely and links to Friends',async()=>{
 const mail=[],options={enabled:()=>true,deliver:async message=>{mail.push(message);},origin:()=>'https://movies.example.com/'};
 assert.equal(await createFriendEmail(options)('<a>@example.com',B),true);const [message]=mail;
 assert.equal(message.to,B);assert.match(message.text,/Accept or decline: https:\/\/movies\.example\.com\/friends/);assert.doesNotMatch(message.html,/<a>@/);assert.doesNotMatch(message.text,/synology|home/i);
 assert.equal(await createFriendEmail({...options,enabled:()=>false})(A,B),false);assert.equal(mail.length,1);
});
