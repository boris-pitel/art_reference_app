import {DatabaseSync} from 'node:sqlite';
import {readdir,readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setPriority,constants} from 'node:os';
import {cachedTmdbRatings,saveTmdbRatings} from '../core/ratings.js';
const root=fileURLToPath(new URL('..',import.meta.url)),folder=resolve(root,'data/ratings');await mkdir(folder,{recursive:true});
try{setPriority(0,constants.priority.PRIORITY_BELOW_NORMAL);}catch{}
const db=new DatabaseSync(resolve(root,'data/movies.sqlite'));db.exec('PRAGMA busy_timeout=10000');
const known=new Set(db.prepare("SELECT DISTINCT external_id FROM movie_external_ids WHERE source='tmdb'").all().map(row=>row.external_id)),records=new Map();
const roots=['data/enrichment-cache/tmdb','data/prime_video-cache','data/netflix-cache','data/azbyka-tmdb-cache'];
let scanned=0,unreadable=0,tail=Promise.resolve();
function status(state,extra={}){const value={state,pid:process.pid,updatedAt:new Date().toISOString(),scanned,unreadable,matchedIdentities:records.size,...extra};
 tail=tail.then(async()=>{const path=resolve(folder,'import-status.json');await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);});return tail;}
async function* files(path){let entries;try{entries=await readdir(path,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
 for(const entry of entries){const file=resolve(path,entry.name);if(entry.isDirectory())yield* files(file);else if(entry.isFile()&&entry.name.endsWith('.json'))yield file;}}
async function* allFiles(){for(const path of roots)yield* files(resolve(root,path));}
const iterator=allFiles();
try{
 await status('reading-cached-ratings');
 await Promise.all(Array.from({length:4},async()=>{for(;;){const next=await iterator.next();if(next.done)break;
  try{const value=JSON.parse(await readFile(next.value,'utf8'));for(const rating of cachedTmdbRatings(value)){
   if(!known.has(rating.externalId))continue;const old=records.get(rating.externalId);
   if(!old||rating.checkedAt>old.checkedAt||(rating.checkedAt===old.checkedAt&&rating.votes>old.votes))records.set(rating.externalId,rating);
  }}catch{unreadable++;}
  scanned++;if(scanned%2000===0){console.log(JSON.stringify({scanned,matched:records.size}));await status('reading-cached-ratings');}
 }}));
 await status('saving');const changed=saveTmdbRatings(db,[...records.values()]);
 const covered=db.prepare("SELECT count(DISTINCT e.movie_id) n FROM movie_external_ids e JOIN movie_ratings r ON r.source=e.source AND r.external_id=e.external_id WHERE e.source='tmdb'").get().n;
 await status('complete',{changed,coveredCatalogueEntries:covered,networkRequests:0});console.log(JSON.stringify({state:'complete',changed,coveredCatalogueEntries:covered,networkRequests:0}));
}catch(error){await status('error',{error:error.message});throw error;}finally{db.close();}
