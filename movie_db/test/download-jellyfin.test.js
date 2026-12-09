import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {notifyJellyfin,jellyfinFolder} from '../downloads/jellyfin.js';

const root=String.raw`\\nas\family share\movies`;
const job={destination:root+String.raw`\Otar Iosseliani\Brigands, Chapter VII (1996)`};

test('the import folder maps to the Jellyfin library path',()=>{
 assert.equal(jellyfinFolder(job,{root,mediaRoot:'/media/movies/'}),'/media/movies/Otar Iosseliani/Brigands, Chapter VII (1996)');
 assert.throws(()=>jellyfinFolder({destination:String.raw`\\nas\family share\other\x`},{root,mediaRoot:'/media/movies'}),/outside/);
});

test('Jellyfin is told about the new folder, and skipped without an admin configuration',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-jf-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 assert.equal((await notifyJellyfin(job,{root,configPath:join(dir,'missing.json'),fetcher:()=>assert.fail('no request')})).status,'skipped');
 const configPath=join(dir,'jellyfin.json');writeFileSync(configPath,JSON.stringify({baseUrl:'http://nas:8096',mediaRoot:'/media/movies',apiKey:'admin-key'}));
 const calls=[];
 const result=await notifyJellyfin(job,{root,configPath,fetcher:async(url,options)=>{calls.push({url:String(url),options});return new Response(null,{status:204});}});
 assert.equal(result.status,'notified');
 assert.equal(calls[0].url,'http://nas:8096/Library/Media/Updated');
 assert.deepEqual(JSON.parse(calls[0].options.body),{Updates:[{Path:'/media/movies/Otar Iosseliani/Brigands, Chapter VII (1996)',UpdateType:'Created'}]});
 assert.match(calls[0].options.headers.Authorization,/Token="admin-key"/);
 await assert.rejects(notifyJellyfin(job,{root,configPath,fetcher:async()=>new Response(null,{status:403})}),/HTTP 403/);
});
