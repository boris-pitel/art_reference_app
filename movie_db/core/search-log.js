import {quotedDialogue} from '../isearch/dialogue.js';

const kinds=new Set(['catalogue','describe','isearch','dialogue','similar']);
const filterKeys=['exactTitle','director','actor','author','provider','type','genre','country','language','year','excludeDocumentaries','access','length','style','category','series','list','mode'];
const meaningfulFilters=filterKeys.filter(key=>!['exactTitle','excludeDocumentaries','mode'].includes(key));
const invalid=message=>Object.assign(new Error(message),{statusCode:400});
export function describeSearch(pathname,params,method='GET'){
 let kind,query='';
 // "Describe a film" is a POST; the other POSTs on this address only explain or check results already searched for.
 if(method!=='GET'){if(pathname!=='/api/isearch'||params.get('identify')!=='1')return null;query=(params.get('q')||'').trim();kind='describe';}
 else if(pathname==='/api/isearch'){query=(params.get('q')||'').trim();kind=quotedDialogue(query).length?'dialogue':'isearch';}
 else if(pathname==='/api/browse'){
  if(params.has('ids')||Number(params.get('offset'))>0)return null;
  query=(params.get('search')||'').trim();
  if(!query&&!meaningfulFilters.some(key=>params.get(key)))return null;
  kind='catalogue';
 }else if(/^\/api\/movies\/\d+\/similar$/.test(pathname))kind='similar';
 else return null;
 const filters={};for(const key of filterKeys){const value=params.get(key);if(value)filters[key]=value.slice(0,200);}
 return {kind,query:query.slice(0,600),filters};
}

export function createSearchLog(db,{now=Date.now}={}){
 const retentionDays=90;let cleanedDay;
 db.exec(`CREATE TABLE IF NOT EXISTS frame_search_log(
  id INTEGER PRIMARY KEY,email TEXT NOT NULL,kind TEXT NOT NULL,query TEXT NOT NULL,
  filters_json TEXT NOT NULL,result_count INTEGER,status INTEGER NOT NULL,duration_ms INTEGER NOT NULL,
  error TEXT,created_at INTEGER NOT NULL,search_text TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS frame_search_log_created ON frame_search_log(created_at);
 CREATE INDEX IF NOT EXISTS frame_search_log_email_id ON frame_search_log(email,id);`);
 return {
  record(email,{kind,query='',filters={},resultCount=null,status,durationMs,error=null}){
   if(!kinds.has(kind)||typeof email!=='string'||!Number.isInteger(status))return;
   const at=now(),day=Math.floor(at/86400000);
   if(cleanedDay!==day){db.prepare('DELETE FROM frame_search_log WHERE created_at<?').run(at-retentionDays*86400000);cleanedDay=day;}
   query=String(query).slice(0,600);const safeFilters={};for(const key of filterKeys)if(filters[key]!=null)safeFilters[key]=String(filters[key]).slice(0,200);
   const json=JSON.stringify(safeFilters);
   db.prepare(`INSERT INTO frame_search_log(email,kind,query,filters_json,result_count,status,duration_ms,error,created_at,search_text)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(email,kind,query,json,Number.isSafeInteger(resultCount)&&resultCount>=0?resultCount:null,status,
    Math.max(0,Math.round(Number(durationMs)||0)),error?String(error).slice(0,500):null,at,(query+' '+json).normalize('NFKC').toLowerCase());
  },
  list(params=new URLSearchParams()){
   const email=(params.get('email')||'').trim().toLowerCase(),q=(params.get('q')||'').trim().normalize('NFKC').toLowerCase(),kind=params.get('kind')||'',cursor=Number(params.get('before')||0);
   if(email.length>254||q.length>200||kind&&!kinds.has(kind)||!Number.isSafeInteger(cursor)||cursor<0)throw invalid('Invalid search-history filter.');
   const rows=db.prepare(`SELECT id,email,kind,query,filters_json,result_count resultCount,status,duration_ms durationMs,error,created_at createdAt
    FROM frame_search_log WHERE created_at>=? AND (?='' OR email=?) AND (?='' OR instr(search_text,?)>0)
    AND (?='' OR kind=?) AND (?=0 OR id<?) ORDER BY id DESC LIMIT 51`).all(now()-retentionDays*86400000,email,email,q,q,kind,kind,cursor,cursor);
   const more=rows.length>50;rows.length=Math.min(rows.length,50);
   return {searches:rows.map(({filters_json,...row})=>({...row,filters:JSON.parse(filters_json)})),nextCursor:more?rows.at(-1).id:null,retentionDays};
  }
 };
}
