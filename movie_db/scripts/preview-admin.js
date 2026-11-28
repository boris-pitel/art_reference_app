// Synthetic data only; never opens or changes the live catalogue.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {createAccountSessions} from '../core/account-sessions.js';
const folder=resolve('output/admin-preview');mkdirSync(folder,{recursive:true});
const path=resolve(folder,'movies.sqlite'),db=openDatabase(path);db.prepare('INSERT OR IGNORE INTO movies(id,title) VALUES(1,?)').run('Example film');db.close();
const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,intelligentSearch:{close(){}}});
const seed=openDatabase(path),sessions=createAccountSessions(seed);for(const email of ['owner@example.com','dmitry@example.com','sergei@example.com'])sessions.issue(email);
seed.prepare('INSERT OR IGNORE INTO user_watchlist VALUES(?,?,?)').run('sergei@example.com',1,new Date().toISOString());seed.close();
mkdirSync(resolve(folder,'subtitles/opensubtitles'),{recursive:true});
writeFileSync(resolve(folder,'subtitles/opensubtitles/catalogue-import-status.json'),JSON.stringify({state:'quota-reached',updatedAt:new Date().toISOString(),remaining:64462,pending:0,totals:{indexed:22496,'needs-timing-review':985,'no-track-found':14009},quota:{remaining:0,requests:2000,resetTime:'2026-11-22T00:00:00.000Z'}}));
app.listen(4322,'127.0.0.1',()=>console.log('Synthetic admin preview: http://127.0.0.1:4322/admin'));
