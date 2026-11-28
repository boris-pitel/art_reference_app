import {readFile,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {synologyPath} from '../core/synology.js';
const execute=promisify(execFile),audit=JSON.parse(await readFile('output/flagged-dvd-review.json','utf8')),db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),report=[];
for(const film of audit.films.filter(f=>f.id!==17)){
 const row=db.prepare('select relative_path from synology_files where id=?').get(film.id),entry={id:film.id,title:film.title,titles:[]};report.push(entry);
 try{const {stdout}=await execute(resolve('data/tools/mkv/makemkv/makemkvcon64.exe'),['--robot','--noscan','info','file:'+synologyPath(row.relative_path).path],{windowsHide:true,timeout:600000,maxBuffer:10*1024*1024});await writeFile('output/mkv-titles-'+film.id+'.log',stdout);
 const titles=new Map();for(const line of stdout.split(/\r?\n/)){let m=/^TINFO:(\d+),(\d+),\d+,(".*")$/.exec(line);if(m){const id=Number(m[1]);if(!titles.has(id))titles.set(id,{index:id,attributes:{},streams:{}});titles.get(id).attributes[m[2]]=JSON.parse(m[3]);}m=/^SINFO:(\d+),(\d+),(\d+),\d+,(".*")$/.exec(line);if(m){const title=titles.get(Number(m[1]));if(!title)continue;title.streams[m[2]]||={};title.streams[m[2]][m[3]]=JSON.parse(m[4]);}}
 entry.titles=[...titles.values()];console.log(film.title+': '+entry.titles.map(t=>t.index+'='+t.attributes[9]).join(', '));
 }catch(e){entry.error=e.code||'Inspection failed';console.log(film.title+': inspection failed');}await writeFile('output/remaining-mkv-titles.json',JSON.stringify(report,null,2));}db.close();
