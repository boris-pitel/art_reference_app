import {runTmdb} from './tmdb-run.js';
import {spawn} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url)),path=resolve(root,'data/tmdb/backfill-status.json');
await mkdir(resolve(root,'data/tmdb'),{recursive:true});
const startedAt=new Date().toISOString();
await writeFile(path,JSON.stringify({running:true,startedAt,stage:'enrichment'},null,2));
try{
 const report=await runTmdb(['--limit','100000','--max-requests','50000','--apply'],root);
 await writeFile(path,JSON.stringify({running:true,startedAt,stage:'indexing',checked:report.checked,subjects:report.subjects,plots:report.plots},null,2));
 await new Promise((done,fail)=>{const child=spawn(process.execPath,['isearch/build.js'],{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',fail);child.on('exit',code=>code===0?done():fail(new Error('Search indexing failed: '+code)));});
 await writeFile(path,JSON.stringify({running:false,startedAt,finishedAt:new Date().toISOString(),stage:'complete',checked:report.checked,subjects:report.subjects,plots:report.plots,review:report.review,errors:report.errors},null,2));
}catch(error){await writeFile(path,JSON.stringify({running:false,startedAt,finishedAt:new Date().toISOString(),stage:'failed',error:error.message},null,2));console.error(error.message);process.exitCode=1;}
