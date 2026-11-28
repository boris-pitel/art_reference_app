// Synthetic catalogue and metadata adapter; no live database or external requests.
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openDatabase} from '../core/database.js';import {ensureSubjectSchema} from '../enrichment/tmdb-store.js';import {createApp} from '../server.js';import {createLiteraryAuthors} from '../core/literary-authors.js';
const folder=mkdtempSync(join(tmpdir(),'frame-author-ui-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);ensureSubjectSchema(db);
for(const [i,title]of ['Stalker','Dead Mountaineer’s Hotel','Days of Eclipse','The Inhabited Island','Dead Man’s Letters'].entries()){
 const id=i+1;db.prepare("INSERT INTO movies(id,title,year,director,country,content_type,description) VALUES(?,?,1979,'Example director','USSR','film','Synthetic preview metadata')").run(id,title);db.prepare("INSERT INTO movie_external_ids VALUES(?,'tmdb',?,'{}','2026-11-26')").run(id,'movie:'+(100+id));
}
const request=async(path,{query}={})=>{
 if(path==='/search/person')return {results:/strug|boris/i.test(query)?[{id:10,name:'Boris Strugatsky'}]:[]};
 if(path==='/person/10/movie_credits')return {crew:[101,102,103,104].map(id=>({id,job:'Novel'}))};
 if(path==='/person/10/tv_credits')return {crew:[]};
 if(path==='/person/10')return {id:10,also_known_as:['Борис Стругацкий']};throw Error('Unknown synthetic metadata');
};
await createLiteraryAuthors(db,{request}).ensure('Strugatsky');db.close();
const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,literaryAuthors:{request},intelligentSearch:{close(){}}});
app.listen(4324,'127.0.0.1',()=>console.log('Synthetic author preview: http://127.0.0.1:4324/?author=Strugatsky'));
