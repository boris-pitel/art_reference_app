import {readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {indexMovies} from '../../isearch/update-movies.js';
const statusPath='data/hbo_max_index_status.json';
const save=async value=>{await writeFile(statusPath+'.tmp',JSON.stringify(value,null,2));await rename(statusPath+'.tmp',statusPath);};
const state={running:true,state:'starting',startedAt:new Date().toISOString(),checked:0};let lock;
try{
 lock=await open('data/hbo_max.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,task:'search-index'}));
 const status=JSON.parse(await readFile('data/hbo_max_refresh_status.json','utf8'));
 if(status.running||!['complete','completed-with-errors'].includes(status.state))throw Error('Finish the HBO Max refresh before indexing.');
 const journal=JSON.parse(await readFile(join(status.folder,'journal.json'),'utf8'));
 const ids=[...new Set(journal.results.filter(r=>['linked-existing-title','new-title-imported'].includes(r.state)).map(r=>r.movieId))];
 state.runId=status.runId;state.total=ids.length;state.state='indexing';state.indexed=0;await save(state);
 for(let i=0;i<ids.length;i+=250){const result=await indexMovies({databasePath:resolve('data/movies.sqlite'),indexPath:resolve('data/isearch.sqlite'),movieIds:ids.slice(i,i+250)});state.checked+=result.titles;state.indexed+=result.indexed;state.updatedAt=new Date().toISOString();await save(state);}
 state.running=false;state.state='complete';state.finishedAt=new Date().toISOString();await save(state);console.log(JSON.stringify(state));
}catch(e){state.running=false;state.state='failed';state.error=e.message;if(lock)await save(state);throw e;}
finally{if(lock){await lock.close();await unlink('data/hbo_max.lock');}}
