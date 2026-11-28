import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {access,appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {vlcFileId,vlcTarget} from '../core/vlc.js';
const root=fileURLToPath(new URL('..',import.meta.url));
try{
 if(process.platform!=='win32'||process.argv.length!==3)throw new Error('A Windows Frame playback link is required.');
 const id=vlcFileId(process.argv[2]),db=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
 let target;try{target=await vlcTarget(db,id);}finally{db.close();}
 let executable;for(const folder of [process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean)){
  const candidate=resolve(folder,'VideoLAN/VLC/vlc.exe');try{await access(candidate);executable=candidate;break;}catch{}
 }
 if(!executable)throw new Error('Install VLC on this Windows computer first.');
 // Separate arguments, no shell, and only catalogue-registered NAS files.
 const player=spawn(executable,['--one-instance','--no-playlist-enqueue',target],{detached:true,stdio:'ignore',shell:false});
 await new Promise((done,reject)=>{player.once('spawn',done);player.once('error',reject);});player.unref();
 await appendFile(resolve(root,'output/vlc-launch.log'),JSON.stringify({at:new Date().toISOString(),fileId:id,launched:true})+'\n');
}catch(error){
 await appendFile(resolve(root,'output/vlc-launch.log'),JSON.stringify({at:new Date().toISOString(),error:error.message})+'\n');process.exitCode=1;
}
