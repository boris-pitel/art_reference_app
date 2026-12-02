import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('streaming admin searches Frame users, grants library access, and revokes it without changing owner access',async()=>{
 const nodes={'streaming-query':{value:'guest'},'streaming-status':{}},tables={},requests=[],grants=new Set();let fail=false;
 const context={$:id=>nodes[id],node:(tag,text)=>({tag,textContent:text}),table:(id,headers,rows)=>{tables[id]=rows;},URLSearchParams,
 api:async(path,options)=>{requests.push({path,options});if(path.startsWith('/api/admin/users?'))return {users:[{email:'guest@example.com'}]};if(options){if(fail)throw Error('Server unavailable');const email=JSON.parse(options.body).email;if(options.method==='PUT')grants.add(email);else grants.delete(email);}return {owner:'owner@example.com',grants:[...grants].map(email=>({email}))};}};
 const source=readFileSync(new URL('../public/admin.js',import.meta.url),'utf8');vm.runInNewContext(source.slice(source.indexOf('let streamingSequence='),source.indexOf('async function refresh()')),context);
 await context.streaming();assert.ok(requests.some(r=>r.path==='/api/admin/users?q=guest'));assert.equal(tables['streaming-users'][0][1],'Not enabled');assert.equal(tables['streaming-grants'][0][2],'Always enabled');
 await tables['streaming-users'][0][2].onclick();assert.ok(grants.has('guest@example.com'));assert.equal(tables['streaming-users'][0][1],'Enabled');assert.match(nodes['streaming-status'].textContent,/Library-wide/);
 await tables['streaming-grants'][1][2].onclick();assert.equal(grants.size,0);assert.equal(tables['streaming-grants'].length,1);
 fail=true;await tables['streaming-users'][0][2].onclick();assert.equal(nodes['streaming-status'].textContent,'Server unavailable');assert.equal(tables['streaming-users'][0][2].disabled,false);
 const player=readFileSync(new URL('../playback/player.html',import.meta.url),'utf8');assert.ok(!player.includes('grant-form'));assert.ok(!player.includes('Who can stream this library'));
});
