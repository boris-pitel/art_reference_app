import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createAccountSessions} from '../core/account-sessions.js';
test('account sessions use opaque hashed tokens, private cookies, stable normalized identity and expiry',()=>{
 const db=new DatabaseSync(':memory:');let now=1000;const sessions=createAccountSessions(db,{now:()=>now}),first=sessions.issue('Person@Example.com'),second=sessions.issue('other@example.com');
 assert.match(first.cookie,/HttpOnly; SameSite=Lax/);assert.match(first.cookie,/; Secure$/);
 const req={headers:{cookie:first.cookie.split(';')[0]}};assert.equal(sessions.identify(req).id,'person@example.com');
 const stored=db.prepare('SELECT token_hash FROM frame_account_sessions').all();assert(stored.every(r=>!first.cookie.includes(r.token_hash)&&r.token_hash.length===64));
 assert.equal(sessions.identify({headers:{cookie:'frame_session=forged'}}),null);
 sessions.revoke(req);assert.equal(sessions.identify(req),null);
 const secondReq={headers:{cookie:second.cookie.split(';')[0]}};assert.equal(sessions.identify(secondReq).id,'other@example.com');now+=15*86400000;assert.equal(sessions.identify(secondReq),null);db.close();
});
