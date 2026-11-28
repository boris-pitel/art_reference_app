import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenSubtitlesClient,selectSubtitle,readSubtitleCandidate} from '../subtitles/opensubtitles-client.js';

const film={title:'Fixture',year:1968,tmdbId:'movie:10331'};
const subtitle=(changes={})=>({id:'1',type:'subtitle',attributes:{language:'en',ai_translated:false,machine_translated:false,foreign_parts_only:false,nb_cd:1,files:[{file_id:123}],feature_details:{feature_type:'Movie',tmdb_id:10331,year:1968},url:'https://www.opensubtitles.com/en/subtitles/1-fixture',from_trusted:false,ratings:8,download_count:20,...changes}});

test('API rate-limit and quota errors expose recovery timing without replaying a download',async()=>{
 let calls=0;
 const limited=createOpenSubtitlesClient({apiKey:'fixture',userAgent:'Frame v1',fetchImpl:async()=>{
  calls++;return new Response('',{status:429,headers:{'Retry-After':'120'}});
 }});
 await assert.rejects(limited.download(123),{status:429,retryAfterMs:120000});assert.equal(calls,1);
 const quota=createOpenSubtitlesClient({apiKey:'fixture',userAgent:'Frame v1',fetchImpl:async()=>
  Response.json({message:'Quota exhausted',reset_time_utc:'2026-11-12T23:59:59Z'},{status:406})});
 await assert.rejects(quota.download(123),{status:406,resetTime:'2026-11-12T23:59:59Z'});
});
test('subtitle selection excludes wrong identities, partial files and automatic translations and prefers trusted sources',()=>{
  const good=subtitle(),trusted=subtitle({from_trusted:true,download_count:1});
  const bad=[{language:'ru'},{ai_translated:true},{machine_translated:true},{foreign_parts_only:true},{nb_cd:2},{files:[]},{release:'ASR automatic captions'},{url:'https://wrong.example/subtitles/1'},
    {feature_details:{feature_type:'Episode',tmdb_id:10331,year:1968}},{feature_details:{feature_type:'Movie',tmdb_id:10331,year:1990}},{feature_details:{feature_type:'Movie',tmdb_id:99,year:1968}}].map(subtitle);
  assert.equal(selectSubtitle([...bad,good,trusted],film),trusted);
  assert.equal(selectSubtitle(bad,film),null);
});
test('API key stays on the official API; approved redirects receive no credentials and quotas stop further requests',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});
    if(url.includes('/subtitles?'))return Response.json({data:[subtitle()]});
    if(url.endsWith('/download'))return Response.json({link:'https://www.opensubtitles.com/download/test',remaining:0,requests:1});
    if(url.includes('/download/test'))return new Response(null,{status:302,headers:{location:'https://dl.opensubtitles.com/file/test'}});
    return new Response('1\n00:00:01,000 --> 00:00:03,000\nDialogue.');
  };
  const client=createOpenSubtitlesClient({apiKey:'private-fixture-key',userAgent:'Frame v1',fetchImpl,pause:async()=>{}});
  assert.equal((await client.search(film)).data.length,1);
  const downloaded=await client.download(123);assert.match(downloaded.text,/Dialogue/);assert.equal(client.remaining,0);
  assert.equal(calls[0].options.headers['Api-Key'],'private-fixture-key');
  assert.equal(new URL(calls[0].url).searchParams.get('tmdb_id'),'10331');assert.equal(new URL(calls[0].url).searchParams.get('ai_translated'),'exclude');
  assert.equal(calls[2].options.headers,undefined);assert.equal(calls[3].options.headers,undefined);
  const count=calls.length;await assert.rejects(client.download(124),/quota exhausted/);assert.equal(calls.length,count);
});
test('untrusted redirects and oversize files fail without leaking the API key',async()=>{
  let calls=0;
  const client=createOpenSubtitlesClient({apiKey:'private-fixture-key',userAgent:'Frame v1',pause:async()=>{},fetchImpl:async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://unrelated.example/file'}});}});
  await assert.rejects(client.downloadLink('https://www.opensubtitles.com/download/test'),/Unexpected subtitle download host/);assert.equal(calls,1);
  await assert.rejects(client.downloadLink('http://www.opensubtitles.com/download/test'),/Unexpected/);assert.equal(calls,1);
  const large=createOpenSubtitlesClient({apiKey:'k',userAgent:'Frame v1',fetchImpl:async()=>new Response('x'.repeat(2000001))});
  await assert.rejects(large.downloadLink('https://dl.opensubtitles.com/test'),/2 MB/);
});
test('API redirects are followed only within the official API and cannot replay a download',async()=>{
  let calls=0;
  const make=location=>createOpenSubtitlesClient({apiKey:'private',userAgent:'Frame v1',pause:async()=>{},fetchImpl:async()=>{calls++;return calls===1?new Response(null,{status:301,headers:{location}}):Response.json({data:[]});}});
  const same=make('/api/v1/subtitles?tmdb_id=10331');assert.deepEqual((await same.search(film)).data,[]);assert.equal(calls,2);
  calls=0;await assert.rejects(make('https://foreign.example/api/v1/subtitles').search(film),/Unexpected API redirect/);assert.equal(calls,1);
  calls=0;await assert.rejects(make('/api/v1/download').download(123),/quota-consuming/);assert.equal(calls,1);
});
test('missing subtitle files are distinguished from the download quota',async()=>{
  const clientFor=fetchImpl=>createOpenSubtitlesClient({apiKey:'private-fixture-key',userAgent:'Frame v1',fetchImpl});
  const invalid=clientFor(async()=>Response.json({message:'Invalid file_id'},{status:406}));
  await assert.rejects(invalid.download(123),{code:'SUBTITLE_FILE_UNAVAILABLE'});
  const gone=clientFor(async url=>url.endsWith('/download')
    ?Response.json({link:'https://dl.opensubtitles.com/test',remaining:1999})
    :new Response(null,{status:410}));
  await assert.rejects(gone.download(123),{code:'SUBTITLE_FILE_UNAVAILABLE'});
  assert.equal(gone.remaining,1999);
  const exhausted=clientFor(async()=>Response.json({message:'Download quota exhausted'},{status:406}));
  await assert.rejects(exhausted.download(123),{status:406,message:'OpenSubtitles download quota exhausted'});
});

test('oversized subtitle candidates are skipped and a later candidate can be read; quota and network failures still stop',async()=>{
  let cancelled=false;
  const header=createOpenSubtitlesClient({apiKey:'fixture',userAgent:'Frame v1',fetchImpl:async()=>new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'content-length':'2000001'}})});
  await assert.rejects(header.downloadLink('https://dl.opensubtitles.com/large'),{code:'SUBTITLE_FILE_TOO_LARGE'});
  assert.equal(cancelled,true);
  const streamed=createOpenSubtitlesClient({apiKey:'fixture',userAgent:'Frame v1',fetchImpl:async url=>new Response(url.endsWith('/1')?'x'.repeat(2000001):'Valid candidate')});
  const read=id=>streamed.downloadLink('https://dl.opensubtitles.com/'+id);
  const accepted=[];
  for(const id of [1,2]){const raw=await readSubtitleCandidate(read,id);if(raw!==null)accepted.push(raw);}
  assert.deepEqual(accepted,['Valid candidate']);
  for(const error of [Object.assign(new Error('quota'),{status:406}),new Error('network failure')]){
    await assert.rejects(readSubtitleCandidate(async()=>{throw error;},1),value=>value===error);
  }
});
