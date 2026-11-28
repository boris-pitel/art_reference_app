import test from 'node:test';
import assert from 'node:assert/strict';
import {isSameOriginWrite} from '../core/request-origin.js';
test('HTTPS tunnel writes require the configured origin and matching host',()=>{
 const origin='https://movies.painterreference.com';
 const headers={host:'movies.painterreference.com',origin,'content-type':'application/json','sec-fetch-site':'same-origin'};
 assert.equal(isSameOriginWrite(headers,origin),true);
 assert.equal(isSameOriginWrite(headers),false);
 assert.equal(isSameOriginWrite({...headers,origin:'https://evil.example'},origin),false);
 assert.equal(isSameOriginWrite({...headers,host:'evil.example'},origin),false);
 assert.equal(isSameOriginWrite({...headers,'sec-fetch-site':'cross-site'},origin),false);
 assert.equal(isSameOriginWrite({...headers,'content-type':'text/plain'},origin),false);
 assert.equal(isSameOriginWrite({host:'127.0.0.1:4318',origin:'http://127.0.0.1:4318','content-type':'application/json'},origin),true);
});
