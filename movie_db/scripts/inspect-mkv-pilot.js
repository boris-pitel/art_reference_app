import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {createWriteStream} from 'node:fs';
import {synologyPath} from '../core/synology.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select relative_path from synology_files where id=17').get();db.close();
const child=spawn(resolve('data/tools/mkv/makemkv/makemkvcon64.exe'),['--robot','--noscan','info','file:'+synologyPath(row.relative_path).path],{windowsHide:true});
const log=createWriteStream('output/mkv-pilot-titles.log');child.stdout.on('data',data=>{log.write(data);process.stdout.write(data);});child.stderr.pipe(process.stderr);child.on('exit',code=>{log.end();process.exitCode=code;});
