import {readFile,writeFile,readdir,stat,lstat,realpath,mkdir,rename} from 'node:fs/promises';
import {win32,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvFile} from 'node:process';
import {openDatabase} from '../core/database.js';
import {synologyRoot,attachSynologyFile} from '../core/synology.js';
import {importSynologyMetadata} from '../core/synology-import.js';
import {createTmdb} from '../enrichment/tmdb.js';
import {safeFolder,inside,canonicalDownloadPath} from '../downloads/files.js';
import {createBitTorrent} from '../downloads/bittorrent.js';
import {indexMovies} from '../isearch/update-movies.js';
const app=fileURLToPath(new URL('..',import.meta.url));loadEnvFile(resolve(app,'.env'));
const planPath=resolve(app,'data/synology-organization-2026-11-15.json');
const db=openDatabase(resolve(app,'data/movies.sqlite'));
const api=createBitTorrent(JSON.parse(await readFile(resolve(app,'data/download-automation.json'),'utf8')));
const save=async p=>{await writeFile(planPath+'.tmp',JSON.stringify(p,null,2));await rename(planPath+'.tmp',planPath);};
const exists=async p=>{try{await lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function inventory(path){const info=await lstat(path);if(info.isSymbolicLink())throw Error('Symlinks require manual review');if(info.isFile())return [{name:'',size:info.size}];if(!info.isDirectory())throw Error('Unsupported library item');const out=[];for(const name of (await readdir(path)).sort()){for(const child of await inventory(win32.join(path,name)))out.push({name:child.name?win32.join(name,child.name):name,size:child.size});}return out;}
async function idle(source){for(const t of await api.list()){const path=canonicalDownloadPath(t.directory);if(path.toLowerCase()===source.toLowerCase()||inside(source,path)||inside(path,source))throw Error('Still present in BitTorrent; leave untouched: '+t.name);}}
try{
 if(!process.argv.includes('--apply')){
  if(await exists(planPath))throw Error('Reviewed plan already exists; use --apply to resume it.');
  const root=await realpath(synologyRoot),entries=[];
  for(const old of db.prepare('SELECT s.*,m.title,m.year,m.director FROM synology_files s JOIN movies m ON m.id=s.movie_id').all())entries.push({title:old.title,year:old.year,director:old.director,primary:old.relative_path,oldId:old.id,movieId:old.movie_id,note:old.note});
  entries.push({title:'A Love in Germany',year:1983,director:'Andrzej Wajda',primary:'Lubov.v.Germanii.1983.TVRip.avi',movieId:144904,edition:'TVRip'});
  const client=createTmdb(resolve(app,'data/synology-tmdb-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:40});
  const fellini=[
   ['The White Sheik','Lo sceicco bianco',1952,String.raw`Lo Sceicco Bianco [DVD9] Criterion\VIDEO_TS\VIDEO_TS.IFO`],
   ['La Dolce Vita','La dolce vita',1960,String.raw`La.Dolce.Vita.Federico.Fellini.1960.Criterion.bdrip-avc\La.Dolce.Vita.Federico.Fellini.1960.Criterion.bdrip-avc.mkv`],
   ['Fellini Satyricon','Fellini – Satyricon',1969,'Fellini.-.Satyricon.1969.Federico.Fellini.DVDRip-AVC.mkv'],
   ["A Director's Notebook",'Block-notes di un regista',1969,'Block-notes di un regista.mkv'],
   ['The Clowns','I clowns',1970,String.raw`Клоуны DVD-9_Custom\VIDEO_TS\VIDEO_TS.IFO`],
   ['Roma','Roma',1972,String.raw`Рим. Феллини\VIDEO_TS\VIDEO_TS.IFO`],
   ["Fellini's Casanova",'Il Casanova di Federico Fellini',1976,'Казанова Феллини (Il Casanova di Federico Fellini) BDRip-AVC [by ale_x2008].mkv']
  ];
  for(const [title,original,year,primary] of fellini){const expected={title:original,alternateTitles:[title],displayTitle:title,year,director:'Federico Fellini',content_type:'film'};let found=await client.lookup(expected);if(found.status!=='matched')found=await client.lookup({...expected,title,alternateTitles:[original]});if(found.status!=='matched')throw Error(title+': '+found.reason);const response=await client.request('/movie/'+found.sourceId.split(':')[1],{append_to_response:'keywords,credits,external_ids'});entries.push({title,year,director:'Federico Fellini',primary,expected,item:response.data,checkedAt:response.checkedAt});}
  for(const e of entries){const top=e.primary.split('\\')[0];e.source=win32.join(root,top);await idle(e.source);const info=await stat(e.source);e.directory=info.isDirectory();e.inventory=await inventory(e.source);if(!e.inventory.length)throw Error('Empty source');e.destination=win32.join(root,safeFolder(e.director),safeFolder(`${e.title} (${e.year})${e.edition?' ['+e.edition+']':''}`));if(!inside(root,e.source)||!inside(root,e.destination)||await exists(e.destination))throw Error('Unsafe path or destination collision');e.newPrimary=win32.relative(root,win32.join(e.destination,e.directory?e.primary.split('\\').slice(1).join('\\'):top));}
  const sources=entries.map(e=>e.source.toLowerCase());if(new Set(sources).size!==sources.length)throw Error('Duplicate source');
  await save({root,createdAt:new Date().toISOString(),entries});console.log(JSON.stringify({planned:entries.length,films:new Set(entries.map(e=>e.director+e.title)).size,requests:client.requests,entries:entries.map(e=>({title:e.title,director:e.director,destination:e.destination,files:e.inventory.length}))},null,2));
 }else{
  const plan=JSON.parse(await readFile(planPath,'utf8'));if(plan.root.toLowerCase()!==(await realpath(synologyRoot)).toLowerCase())throw Error('Library root changed');
  for(const e of plan.entries){if(e.done)continue;
   if(!inside(plan.root,e.source)||!inside(plan.root,e.destination))throw Error('Unsafe planned location');
   await idle(e.source);
   if(!e.moving){if(await exists(e.destination))throw Error('Destination already exists');if(JSON.stringify(await inventory(e.source))!==JSON.stringify(e.inventory))throw Error('Source changed');await mkdir(win32.dirname(e.destination),{recursive:true});if(!inside(plan.root,await realpath(win32.dirname(e.destination))))throw Error('Destination outside library');e.moving=true;await save(plan);}
   const sourceExists=await exists(e.source),destExists=await exists(e.destination);
   if(e.directory){if(sourceExists&&destExists)throw Error('Collision');if(sourceExists)await rename(e.source,e.destination);if(JSON.stringify(await inventory(e.destination))!==JSON.stringify(e.inventory))throw Error('Moved directory verification failed');}
   else{if(!destExists)await mkdir(e.destination);const target=win32.join(plan.root,e.newPrimary);if(sourceExists&&await exists(target))throw Error('Collision');if(sourceExists)await rename(e.source,target);if(JSON.stringify(await inventory(target))!==JSON.stringify(e.inventory))throw Error('Moved video verification failed');}
   if(!e.movieId){const result=importSynologyMetadata(db,e.expected,e.item,e.checkedAt);e.movieId=result.movieId;e.created=result.created;await save(plan);}
   if(e.oldId){const linked=db.prepare('SELECT * FROM synology_files WHERE id=?').get(e.oldId);if(linked.relative_path!==e.primary&&linked.relative_path!==e.newPrimary)throw Error('Catalogue link changed');db.prepare('UPDATE synology_files SET relative_path=?,checked_at=? WHERE id=?').run(e.newPrimary,new Date().toISOString(),e.oldId);}
   await attachSynologyFile(db,e.movieId,e.newPrimary,{note:e.note||null});e.done=true;await save(plan);console.log(JSON.stringify({organized:e.title,movieId:e.movieId,path:e.newPrimary}));
  }
  const ids=plan.entries.filter(e=>e.item).map(e=>e.movieId);console.log(JSON.stringify({index:await indexMovies({databasePath:resolve(app,'data/movies.sqlite'),indexPath:resolve(app,'data/isearch.sqlite'),movieIds:ids})}));plan.completedAt=new Date().toISOString();await save(plan);
 }
}finally{db.close();}
