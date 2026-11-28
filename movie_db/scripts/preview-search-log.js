// Synthetic data only; never opens the live catalogue.
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openDatabase} from '../core/database.js';import {createApp} from '../server.js';import {createSearchLog} from '../core/search-log.js';
const folder=mkdtempSync(join(tmpdir(),'frame-search-ui-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);db.exec("INSERT INTO movies(id,title) VALUES(1,'Example film')");
const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,intelligentSearch:{close(){}}});const log=createSearchLog(db);
for(const row of [
 {email:'dmitry@example.com',kind:'isearch',query:'Polish movie about Warsaw uprising. Fighters hide in the sewage system.',filters:{country:'Poland'},resultCount:1,status:200,durationMs:6218},
 {email:'owner@example.com',kind:'dialogue',query:'"Of all the gin joints in all the towns in all the world, she walks into mine"',resultCount:4,status:200,durationMs:747},
 {email:'sergei@example.com',kind:'isearch',query:'uncle',resultCount:null,status:503,durationMs:60000,error:'That search took too long. Please try again.'},
 {email:'owner@example.com',kind:'catalogue',query:'',filters:{director:'Andrzej Wajda'},resultCount:32,status:200,durationMs:11},
 {email:'owner@example.com',kind:'similar',query:'Persona',filters:{mode:'themes'},resultCount:24,status:200,durationMs:1106}
]){const {email,...event}=row;log.record(email,event);}db.close();
app.listen(4323,'127.0.0.1',()=>console.log('Synthetic search history: http://127.0.0.1:4323/admin#searches'));
