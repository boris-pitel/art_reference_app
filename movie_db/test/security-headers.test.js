import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {get} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createRecommendationEmail} from '../core/recommendation-email.js';
import {createApp} from '../server.js';

const people=Array.from({length:6},(_,i)=>`p${i}@example.com`),config={user:'x@example.com',appPassword:'x',fromName:'Frame'};
const mailer=sendMail=>{const db=new DatabaseSync(':memory:');return createRecommendationEmail(db,{friendsOf:()=>people,config,dailyLimit:3,transport:{sendMail}});};
const send=(mail,to,id=1)=>mail.send({sender:'a@example.com',recipient:to,movie:{id,title:'Stalker'},origin:'https://m.example'});

test('overlapping recommendation emails cannot pass the daily limit or repeat the same film',async()=>{
 let sends=0;const mail=mailer(async()=>{sends++;await new Promise(done=>setTimeout(done,20));});
 const same=await Promise.allSettled([1,2,3,4].map(()=>send(mail,people[0])));
 assert.equal(sends,1);assert.deepEqual(same.slice(1).map(r=>r.reason.statusCode),[409,409,409]);
 const many=await Promise.allSettled(people.slice(1).map(to=>send(mail,to)));
 assert.equal(sends,3);assert.deepEqual(many.map(r=>r.status==='fulfilled'?200:r.reason.statusCode),[200,200,429,429,429]);
});
test('a failed email does not use up the daily limit',async()=>{
 let broken=true;const mail=mailer(()=>{if(broken)throw Error('offline');return Promise.resolve();}),log=console.error;console.error=()=>{};
 try{for(let i=0;i<5;i++)await assert.rejects(send(mail,people[0]),{statusCode:502});}finally{console.error=log;}
 broken=false;assert.equal((await send(mail,people[0])).remainingToday,2);
});
test('pages refuse framing and foreign scripts, and only the public address asks for HTTPS',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-headers-')),path=join(folder,'movies.sqlite');openDatabase(path).close();
 const app=createApp(path,{publicOrigin:'https://movies.example.com',identity:{localEmail:'owner@example.com'},accounts:{config:null},downloadWorker:false,playbackEnabled:false,intelligentSearch:{close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 try{
  for(const page of ['/login','/','/friends','/admin','/downloads','/api/friends','/missing']){const {headers}=await fetch(base+page),csp=headers.get('content-security-policy');
   assert.match(csp,/frame-ancestors 'none'/,page);assert.match(csp,/script-src 'self';/);assert.equal(headers.get('x-frame-options'),'DENY');assert.equal(headers.get('strict-transport-security'),null);}
  const classical=await fetch(base+'/classical'),nonce=/script-src 'self' 'nonce-([^']+)'/.exec(classical.headers.get('content-security-policy'))[1];
  assert.ok((await classical.text()).includes(`<script type="module" nonce="${nonce}">`));
  const headers=await new Promise((done,fail)=>get(base+'/login',{headers:{Host:'movies.example.com'}},response=>{response.resume();done(response.headers);}).on('error',fail));
  assert.equal(headers['strict-transport-security'],'max-age=31536000');
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
