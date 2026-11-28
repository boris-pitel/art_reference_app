import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseSubtitles} from './parse.js';
import {matchSubtitleMovies,saveSubtitleTrack} from './store.js';
import {embed} from '../isearch/model.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const films=[
  {title:'Night of the Living Dead',year:1968,tmdbId:'movie:10331',item:'Night.Of.The.Living.Dead_1080p',file:'NightOfTheLivingDead_DVD5.asr.srt'},
  {title:'His Girl Friday',year:1940,tmdbId:'movie:3085',item:'his_girl_friday',file:'his_girl_friday.asr.srt'},
];
const folder=resolve(root,'data/subtitles');await mkdir(folder,{recursive:true});
const catalogue=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
const index=new DatabaseSync(resolve(root,'data/isearch.sqlite'));index.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
try{
 const summary=[];
 for(const film of films){
   const movies=matchSubtitleMovies(catalogue,film);
   const metadataResponse=await fetch(`https://archive.org/metadata/${film.item}`,{signal:AbortSignal.timeout(30000)});
   if(!metadataResponse.ok)throw new Error(`Archive metadata unavailable (${metadataResponse.status})`);
   const metadata=await metadataResponse.json(),license=metadata.metadata?.licenseurl;
   if(metadata.metadata?.title!==film.title||Number(metadata.metadata?.year)!==film.year||!/^https?:\/\/creativecommons\.org\/(?:licenses\/publicdomain|publicdomain\/mark\/1\.0)\/?$/.test(license||''))throw new Error('Archive title, year or public-domain statement changed; review before importing');
   const file=metadata.files?.find(file=>file.name===film.file);
   if(!file||Number(file.size)>2_000_000)throw new Error('Expected small subtitle file unavailable');
   const path=resolve(folder,film.file),download=`https://archive.org/download/${film.item}/${encodeURIComponent(film.file)}`;
   let raw;
   try{raw=await readFile(path,'utf8');}catch(error){
     if(error.code!=='ENOENT')throw error;
     const response=await fetch(download,{signal:AbortSignal.timeout(30000)});
     if(!response.ok)throw new Error(`Subtitle download failed (${response.status})`);
     raw=await response.text();parseSubtitles(raw);await writeFile(path,raw,'utf8');
   }
   const cues=parseSubtitles(raw),track={key:`archive:${film.item}:${film.file}`,language:'en',quality:'automatic',sourceUrl:`https://archive.org/details/${film.item}`,licenseUrl:license};
   const saved=await saveSubtitleTrack(index,movies,track,cues,texts=>embed(texts));
   const result={title:film.title,year:film.year,cues:cues.length,...saved,sourceUrl:track.sourceUrl,quality:track.quality};summary.push(result);console.log(JSON.stringify(result));
 }
 await writeFile(resolve(folder,'pilot-summary.json'),JSON.stringify({checkedAt:new Date().toISOString(),films:summary},null,2));
}finally{index.close();catalogue.close();}
