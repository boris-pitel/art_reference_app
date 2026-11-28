// Adopt only this reviewed legacy job; the regular importer remains scoped to _Incoming.
import {readFile} from 'node:fs/promises';
import {writeFileSync,renameSync} from 'node:fs';
import {resolve,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvFile} from 'node:process';
import {createBitTorrent,complete} from '../downloads/bittorrent.js';
import {createPipeline} from '../downloads/pipeline.js';
import {createMovieMatcher} from '../downloads/matching.js';
import {createTmdb} from '../enrichment/tmdb.js';
import {synologyRoot,attachSynologyFile} from '../core/synology.js';
import {openDatabase} from '../core/database.js';
const root=fileURLToPath(new URL('..',import.meta.url));loadEnvFile(resolve(root,'.env'));
const hash='03D17D13652614AEC95F60705268A9CE8256B46F';
const journal=resolve(root,'data/synology-possessed-import.json');
const api=createBitTorrent(JSON.parse(await readFile(resolve(root,'data/download-automation.json'),'utf8')));
let job;try{job=JSON.parse(await readFile(journal,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
function save(value){job=value;writeFileSync(journal+'.tmp',JSON.stringify(job,null,2));renameSync(journal+'.tmp',journal);}
const client=createTmdb(resolve(root,'data/synology-tmdb-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:10});
const matcher=createMovieMatcher(resolve(root,'data'),{client});
if(!job){
 const torrent=(await api.list()).find(t=>t.hash===hash);if(!torrent||!complete(torrent))throw Error('The reviewed download is not complete.');
 const expected={title:'Les Possédés',alternateTitles:['The Possessed','The Devils'],year:1988,director:'Andrzej Wajda',content_type:'film'};
 const matched=await client.lookup(expected);if(matched.status!=='matched')throw Error('Identity requires review: '+matched.reason);
 const metadata=await matcher.details(Number(matched.sourceId.split(':')[1]));
 if(metadata.director!=='Andrzej Wajda'||metadata.year!==1988)throw Error('Director/year mismatch');
 const files=await api.files(hash);if(files.length!==2||files.some(f=>f.priority<=0||f.downloaded!==f.size))throw Error('Both editions must be complete.');
 const hd=files.find(f=>f.name.includes('(HD)')&&f.name.endsWith('.m4v'));if(!hd)throw Error('HD edition not identified');
 await save({hash,name:torrent.name,stage:'identifying',metadata,mainFile:hd.index,createdAt:new Date().toISOString()});
}
const db=openDatabase(resolve(root,'data/movies.sqlite'));
try{
 const scoped={...api,list:async()=>(await api.list()).filter(t=>t.hash===hash)};
 const store={get:id=>id===hash?job:null,put:save,all:()=>[job]};
 const pipeline=createPipeline({store,api:scoped,matcher,db,databasePath:resolve(root,'data/movies.sqlite'),indexPath:resolve(root,'data/isearch.sqlite'),incoming:win32.join(synologyRoot,'Les possédés')});
 await pipeline.tick();
 if(job.stage!=='ready')throw Error(job.error||'Import not ready: '+job.stage);
 // Keep both downloaded editions available on the same film entry.
 for(const file of job.files)await attachSynologyFile(db,job.movieId,win32.relative(synologyRoot,file.destination),{note:file.name.includes('(HD)')?'HD edition':'Standard-definition edition'});
 job.editionsRegistered=true;await save(job);
 console.log(JSON.stringify({stage:job.stage,movieId:job.movieId,title:job.metadata.title,director:job.metadata.director,files:job.files.map(f=>f.destination)}));
}finally{db.close();}
