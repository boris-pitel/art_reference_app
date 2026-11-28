import {readFile,writeFile,realpath,readdir,stat,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {win32} from 'node:path';
for(const id of process.argv.slice(2).map(Number)){
 const path='output/mkv-publish-'+id+'.json',state=JSON.parse(await readFile(path,'utf8'));if(state.state!=='live-verified'||state.dvdRemoved)throw Error('Choose a verified, uncleaned replacement.');
 const base=String.raw`\\192.168.1.14\family share\_FrameMkvWork`,[root,holding]=await Promise.all([realpath(base),realpath(state.holding)]),relative=win32.relative(root,holding);
 if(!relative||relative.startsWith('..')||win32.isAbsolute(relative)||win32.basename(holding)!=='OriginalDVD'||!win32.basename(win32.dirname(holding)).startsWith(id+'-'))throw Error('DVD cleanup containment check failed.');
 const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select * from synology_files where id=?').get(id);db.close();if(row.relative_path!==state.relative||!state.relative.toLowerCase().endsWith('.mkv')||(await stat(state.destination)).size!==row.bytes)throw Error('Registered MKV changed.');
 const files=await readdir(holding,{withFileTypes:true});if(!files.length||files.some(f=>!f.isFile()||!/^(?:VIDEO_TS|VTS_\d{2}_\d)\.(?:IFO|BUP|VOB)$/i.test(f.name)))throw Error('Unexpected files in DVD holding folder; keep for review.');
 await writeFile('output/dvd-removal-inventory-'+id+'.json',JSON.stringify({id,path:holding,files:files.map(f=>f.name),replacement:state.destination,at:new Date().toISOString()}));await rm(holding,{recursive:true});
 const statusPath='output/remaining-mkv-conversion-status.json',report=JSON.parse(await readFile(statusPath,'utf8')),film=report.films.find(f=>f.id===id);
 for(const old of [...(film.partOutputs||[]),...(film.originalRemuxOutputs||[])]){try{const actual=await realpath(old.file);if(win32.dirname(actual).toLowerCase()!==win32.dirname(holding).toLowerCase()||win32.extname(actual).toLowerCase()!=='.mkv'||actual.toLowerCase()===state.destination.toLowerCase())throw Error('Temporary MKV cleanup containment failed.');await rm(actual);}catch(e){if(e.code!=='ENOENT')throw e;}}
 film.state='live-verified';film.libraryFile=state.destination;film.dvdRemoved=true;await writeFile(statusPath,JSON.stringify(report,null,2));await writeFile('data/dvd-preparation/status-'+id+'.json',JSON.stringify({fileId:id,title:state.title,state:'MKV replacement ready',languages:['English'],checkedAt:new Date().toISOString()}));await writeFile(path,JSON.stringify({...state,dvdRemoved:true,cleanupAt:new Date().toISOString()}));console.log(state.title+': original DVD removed after verified replacement.');
}
