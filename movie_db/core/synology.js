import {win32,posix} from 'node:path';
import {stat,realpath} from 'node:fs/promises';

export const synologyRoot=process.env.FRAME_SYNOLOGY_ROOT||String.raw`\\192.168.1.14\family share\movies`;
export const synologyPaths=root=>root.startsWith('/')?posix:win32;
export const nativeSynologyPath=(root,relative)=>synologyPaths(root).join(root,...relative.replaceAll('/','\\').split('\\'));
export const synologyProvider={id:'synology',name:'Synology',
 description:'Your movie files on the home Synology NAS. Open the file path on a computer, or watch in Infuse on Apple TV while connected to your home network.'};
// Home copies marked as public domain may be watched by every member, under a name that does not mention the home library.
export const publicDomainProvider={id:'public_domain',name:'Public domain',description:'Classic films in the US public domain, free to watch here in Kino Lantern.'};
const videoExtensions=new Set(['.mkv','.mp4','.avi','.mov','.m4v','.webm','.mpg','.mpeg','.ts','.m2ts']);
const bad=message=>Object.assign(new Error(message),{statusCode:400});
export function ensureSynologySchema(db){db.exec(`CREATE TABLE IF NOT EXISTS synology_files (
 id INTEGER PRIMARY KEY,movie_id INTEGER NOT NULL REFERENCES movies(id),
 relative_path TEXT NOT NULL COLLATE NOCASE UNIQUE,bytes INTEGER NOT NULL,checked_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS synology_files_movie ON synology_files(movie_id);`);
 if(!db.prepare('PRAGMA table_info(synology_files)').all().some(c=>c.name==='note'))db.exec('ALTER TABLE synology_files ADD COLUMN note TEXT');
 if(!db.prepare('PRAGMA table_info(synology_files)').all().some(c=>c.name==='public_domain'))db.exec('ALTER TABLE synology_files ADD COLUMN public_domain INTEGER NOT NULL DEFAULT 0');}
export function synologyPath(value,root=synologyRoot){
 if(typeof value!=='string'||!value.trim()||value.length>1500||/[\x00-\x1f<>:"|?*]/.test(value))throw bad('Enter a movie filename or a relative path inside the Synology movies folder.');
 const relative=value.trim().replaceAll('/','\\');
 if(win32.isAbsolute(relative)||relative.split('\\').some(part=>!part||part==='..'||part==='.'||/[. ]$/.test(part)))throw bad('Use a relative path inside the Synology movies folder.');
 const dvd=win32.basename(relative).toUpperCase()==='VIDEO_TS.IFO'&&win32.basename(win32.dirname(relative)).toUpperCase()==='VIDEO_TS';
 if(!dvd&&!videoExtensions.has(win32.extname(relative).toLowerCase()))throw bad('Choose a video file, such as MKV or MP4, or a DVD VIDEO_TS\\VIDEO_TS.IFO file.');
 return {relative,path:nativeSynologyPath(root,relative)};
}
export function readSynologyFiles(db,ids=null,root=synologyRoot){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='synology_files'").get())return [];
 const rows=ids?db.prepare('SELECT * FROM synology_files WHERE movie_id IN (SELECT value FROM json_each(?)) ORDER BY relative_path').all(JSON.stringify(ids)):
 db.prepare('SELECT * FROM synology_files ORDER BY relative_path').all();
 return rows.map(row=>{const dvd=win32.basename(row.relative_path).toUpperCase()==='VIDEO_TS.IFO';const path=nativeSynologyPath(root,row.relative_path),paths=synologyPaths(root);return {id:row.id,movieId:row.movie_id,relativePath:row.relative_path,path:dvd?paths.dirname(paths.dirname(path)):path,format:dvd?'dvd':'video',note:row.note||null,publicDomain:!!row.public_domain,bytes:row.bytes,checkedAt:row.checked_at};});
}
export function setPublicDomain(db,fileId,movieIds,value){
 if(typeof value!=='boolean')throw bad('Choose whether everyone can watch this film.');
 return db.prepare('UPDATE synology_files SET public_domain=? WHERE id=? AND movie_id IN (SELECT value FROM json_each(?))').run(value?1:0,fileId,JSON.stringify(movieIds)).changes>0;
}
export async function attachSynologyFile(db,movieId,value,{root=synologyRoot,inspect=stat,canonical=realpath,note=null}={}){
 if(note!==null&&(typeof note!=='string'||note.length>1000))throw bad('Invalid edition note');
 if(!db.prepare('SELECT 1 FROM movies WHERE id=?').get(movieId))throw Object.assign(new Error('Movie not found'),{statusCode:404});
 const file=synologyPath(value,root);
 // Resolve junctions/symlinks as well as lexical traversal before accepting a path.
 let details;try{
  let timer;try{details=await Promise.race([(async()=>{
   const [base,target]=await Promise.all([canonical(root),canonical(file.path)]);
   const paths=synologyPaths(root),relative=paths.relative(base,target);
   if(!relative||relative==='..'||relative.startsWith('..'+paths.sep)||paths.isAbsolute(relative))throw bad('The file must be inside the Synology movies folder.');
   return inspect(file.path);
  })(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('NAS timeout')),10000);})]);}finally{clearTimeout(timer);}
 }catch(error){if(error.statusCode)throw error;throw Object.assign(new Error('Cannot read this video on Synology. Check the filename, NAS connection and folder permissions.'),{statusCode:422});}
 if(!details.isFile()||details.size<=0)throw bad('Choose a non-empty video file.');
 const existing=db.prepare('SELECT movie_id FROM synology_files WHERE relative_path=?').get(file.relative);
 if(existing&&existing.movie_id!==movieId)throw Object.assign(new Error('This file is already attached to another movie.'),{statusCode:409});
 db.prepare(`INSERT INTO synology_files(movie_id,relative_path,bytes,checked_at,note) VALUES(?,?,?,?,?)
 ON CONFLICT(relative_path) DO UPDATE SET bytes=excluded.bytes,checked_at=excluded.checked_at,note=COALESCE(excluded.note,synology_files.note)`).run(movieId,file.relative,details.size,new Date().toISOString(),note);
 return readSynologyFiles(db,[movieId],root);
}
