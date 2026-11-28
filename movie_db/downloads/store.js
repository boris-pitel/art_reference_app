import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export function openDownloads(path){mkdirSync(dirname(path),{recursive:true});const db=new DatabaseSync(path);db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS jobs(hash TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
 const get=hash=>{const row=db.prepare('SELECT data FROM jobs WHERE hash=?').get(hash);return row?JSON.parse(row.data):null;};
 return {db,get,all(){return db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(row=>JSON.parse(row.data));},
  put(job){db.prepare('INSERT INTO jobs VALUES(?,?) ON CONFLICT(hash) DO UPDATE SET data=excluded.data').run(job.hash,JSON.stringify({...job,updatedAt:new Date().toISOString()}));},
  state(value){if(value)db.prepare("INSERT OR REPLACE INTO state VALUES('worker',?)").run(JSON.stringify({...value,updatedAt:new Date().toISOString()}));const row=db.prepare("SELECT value FROM state WHERE key='worker'").get();return row?JSON.parse(row.value):{state:'setup',message:'Connect BitTorrent to start automatic importing.'};},close(){db.close();}};
}
