import {loadEnvFile} from 'node:process';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {createTmdb} from '../enrichment/tmdb.js';
import {openDatabase} from '../core/database.js';
import {ensureSynologySchema,attachSynologyFile} from '../core/synology.js';
import {importSynologyMetadata} from '../core/synology-import.js';
import {indexMovies} from '../isearch/update-movies.js';
const root=fileURLToPath(new URL('..',import.meta.url));loadEnvFile(root+'/.env');
const entries=[
 ['The Revenge','Zemsta',2002,String.raw`Mest.pretenders.avi`],
 ['Miss Nobody','Panna Nikt',1996,String.raw`nikt.dvdrip.[x264.aac.ru.pl].mkv`],
 ['Sweet Rush','Tatarak',2009,String.raw`Tatarak.2009.HDTV.1080i.mkv`],
 ['Holy Week','Wielki Tydzień',1995,String.raw`Wielki Tydzien 1995 TVP HD 1080i.rus.ukr.pol.ts`],
 ['A Love in Germany','Eine Liebe in Deutschland',1983,String.raw`Eine Liebe in Deutschland [DVD5 (custom)]\VIDEO_TS\VIDEO_TS.IFO`],
 ['Gates to Paradise','Bramy raju',1968,String.raw`Gates to Paradise\Gates to Paradise.avi`],
 ['Nastasja','Nastazja',1994,String.raw`Nastazja\Nastazja.avi`],
 ['Pan Tadeusz','Pan Tadeusz',1999,String.raw`pan_tadeush_2.18_[torrents.ru]_by_bm11\pan_tadeush_2.18_[torrents.ru]_by_bm11.avi`],
 ['Pilate and Others','Pilatus und andere',1972,String.raw`Pilat_i_drugie_[torrents.ru]\Пилат и другие - Pilatus Und Andere [1972].avi`],
 ['The Condemnation of Franciszek Kłos','Wyrok na Franciszka Kłosa',2000,String.raw`Prigovor_F_K\Prigovor.Frantishku.Klosu.2000.DVDRip.XviD.Rus-Pl.Rutracker&Kinosvalka.avi`],
];
const apply=process.argv.includes('--apply'),client=createTmdb(root+'/data/synology-tmdb-cache',{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:80}),results=[];
const plan=[];
for(const [title,original,year,path] of entries){
 const expected={title:original,alternateTitles:[title],displayTitle:title,year,director:'Andrzej Wajda',content_type:'film'};
 let found=await client.lookup(expected);
 if(found.status!=='matched'){const alternate={...expected,title,alternateTitles:[original]};found=await client.lookup(alternate);if(found.status==='matched')Object.assign(expected,alternate);}
 // Holy Week is produced in 1995 and released in 1996 in TMDB; verify all directors before accepting next-year releases.
 if(found.status!=='matched'){const alternate={...expected,title,alternateTitles:[original],year:year+1,catalogueYear:year};found=await client.lookup(alternate);if(found.status==='matched')Object.assign(expected,alternate);}
 if(found.status!=='matched')throw new Error(title+': '+found.reason);
 const value=await client.request('/movie/'+found.sourceId.split(':')[1],{append_to_response:'keywords,credits,external_ids'});
 plan.push({expected,item:value.data,checkedAt:value.checkedAt,path});
 console.log(JSON.stringify({title,verified:found.sourceId,path}));
}
await writeFile(root+'/data/synology-wajda-plan.json',JSON.stringify(plan,null,2));
if(apply){const db=openDatabase(root+'/data/movies.sqlite');try{ensureSynologySchema(db);
 for(const entry of plan){const imported=importSynologyMetadata(db,entry.expected,entry.item,entry.checkedAt);await attachSynologyFile(db,imported.movieId,entry.path,{note:entry.path.includes('Eine Liebe')?'Release listing describes this DVD edition as a shortened version.':null});results.push({...imported,path:entry.path});}
}finally{db.close();}
 console.log(JSON.stringify({searchIndex:await indexMovies({databasePath:root+'/data/movies.sqlite',indexPath:root+'/data/isearch.sqlite',movieIds:results.map(row=>row.movieId)})}));}
await writeFile(root+'/data/synology-wajda-import.json',JSON.stringify({checkedAt:new Date().toISOString(),apply,requests:client.requests,results},null,2));
console.log(JSON.stringify({apply,requests:client.requests,results},null,2));
