import {collect} from './collect.js';
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../..',import.meta.url)),path=resolve(root,'data/prime_video_backfill_status.json'),startedAt=new Date().toISOString();
await writeFile(path,JSON.stringify({running:true,stage:'collection',startedAt},null,2));
try{const result=await collect(['--apply']);await writeFile(path,JSON.stringify({running:true,stage:'indexing',startedAt,titles:result.records.length},null,2));await new Promise((done,fail)=>{const child=spawn(process.execPath,['isearch/build.js'],{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',fail);child.on('exit',code=>code===0?done():fail(new Error('I-search indexing failed')));});await writeFile(path,JSON.stringify({running:false,stage:'complete',startedAt,finishedAt:new Date().toISOString(),titles:result.records.length,excluded:result.excluded.length},null,2));}catch(e){await writeFile(path,JSON.stringify({running:false,stage:'failed',startedAt,error:e.message},null,2));console.error(e.message);process.exitCode=1;}
