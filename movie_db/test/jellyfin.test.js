import test from 'node:test';
import assert from 'node:assert/strict';
import {matchJellyfinFiles,createJellyfin} from '../core/jellyfin.js';

const settings={baseUrl:'http://192.168.1.14:8096',serverId:'abc123',mediaRoot:'/media/movies'};
test('playback uses exact NAS editions, handles DVD folders and Unicode, and rejects ambiguity or path escape',()=>{
 const files=[{id:1,relativePath:'Wajda/The Ashes (1965)/Film.mkv'},{id:2,relativePath:'Wajda/DVD/VIDEO_TS/VIDEO_TS.IFO'},{id:3,relativePath:'Wajda/Les posse\u0301de\u0301s.m4v'},{id:4,relativePath:'../private.mkv'},{id:5,relativePath:'ambiguous.mkv'}];
 const items=[{Id:'a1',Name:'Wrong metadata title',Path:'/media/movies/Wajda/The Ashes (1965)/Film.mkv'},
 {Id:'a2',Path:'/media/movies/Wajda/DVD'}, {Id:'a3',Path:'/media/movies/Wajda/Les possédés.m4v'},
 {Id:'b1',Path:'/other/movies/Wajda/The Ashes (1965)/Film.mkv'},
 {Id:'b2',Path:'/media/movies/ambiguous.mkv'},{Id:'b3',Path:'/media/movies/ambiguous.mkv'},
 {Id:'../../bad',Path:'/media/movies/private.mkv'}];
 const links=matchJellyfinFiles(files,items,settings);
 assert.deepEqual(links.map(l=>l.fileId),[1,2,3]);
 assert.equal(links[0].url,'http://192.168.1.14:8096/web/#/details?id=a1&serverId=abc123');
 assert.throws(()=>matchJellyfinFiles(files,items,{...settings,baseUrl:'javascript:alert(1)'}));
});

test('API integration pages through the library, shares refreshes, keeps tokens out of links and fails safely offline',async()=>{
 let at=1000,offline=false;const calls=[];
 const secret='a'.repeat(32),filler=Array.from({length:200},(_,i)=>({Id:'item'+i,Path:'/media/movies/unmatched'+i+'.mkv'}));
 const adapter=createJellyfin({config:{...settings,apiKey:secret},now:()=>at,fetcher:async(url,options)=>{
  calls.push({url:String(url),auth:options.headers.Authorization});
  assert.equal(options.redirect,'error');assert.ok(options.headers.Authorization.includes(secret));assert.ok(!String(url).includes(secret));
  if(offline)throw Error('Network failure including secret '+secret);
  return {ok:true,json:async()=>url.pathname==='/System/Info'?{Id:'abc123'}:url.searchParams.get('StartIndex')==='0'?{Items:filler,TotalRecordCount:201}:{Items:[{Id:'target',Path:'/media/movies/film.mkv'}],TotalRecordCount:201}};
 }});
 const files=[{id:1,relativePath:'film.mkv'}];
 const [first,parallel]=await Promise.all([adapter.links(files),adapter.links(files)]);
 assert.equal(first.links.length,1);assert.deepEqual(first,parallel);assert.equal(calls.length,3);
 assert.ok(!JSON.stringify(first).includes(secret));
 await adapter.links(files);assert.equal(calls.length,3);
 at+=61000;offline=true;
 const unavailable=await adapter.links(files);assert.equal(unavailable.available,false);assert.deepEqual(unavailable.links,[]);assert.ok(!JSON.stringify(unavailable).includes(secret));
 const count=calls.length;await adapter.links(files);assert.equal(calls.length,count);
});

test('missing or disabled configuration does not contact the NAS',async()=>{
 let requested=false;const fetcher=async()=>{requested=true;throw Error();};
 assert.deepEqual(await createJellyfin({config:{enabled:false},fetcher}).links([]),{enabled:false,links:[]});
 assert.deepEqual(await createJellyfin({configPath:'nonexistent-jellyfin-config.json',fetcher}).links([]),{enabled:false,links:[]});
 assert.equal(requested,false);
});
