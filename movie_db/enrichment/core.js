// Add fields here, independently of streaming-provider collectors.
export const fields={country:{column:'country',valid:value=>typeof value==='string'&&!!value.trim()}};
export const missing=value=>value==null||typeof value==='string'&&!value.trim();
export function planEnrichment(results,requested){
 for(const field of requested)if(!Object.hasOwn(fields,field))throw new Error(`Unsupported enrichment field: ${field}`);
 return results.map(result=>{
  const updates={};if(result.status==='matched')for(const field of requested){const value=result.values?.[field];if(missing(result.row[fields[field].column])&&!missing(value)&&fields[field].valid(value))updates[field]=value;}
  return {...result,updates};
 });
}
export function applyEnrichment(db,plan,source,checkedAt=new Date().toISOString()){
 let updated=0;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec(`CREATE TABLE IF NOT EXISTS metadata_enrichment (
   movie_id INTEGER NOT NULL REFERENCES movies(id),field TEXT NOT NULL,source TEXT NOT NULL,
   source_id TEXT NOT NULL,source_url TEXT NOT NULL,value_json TEXT NOT NULL,evidence_json TEXT NOT NULL,
   checked_at TEXT NOT NULL,PRIMARY KEY(movie_id,field))`);
  for(const result of plan){
   if(result.status!=='matched')continue;
   for(const [field,value] of Object.entries(result.updates)){
    const spec=Object.hasOwn(fields,field)?fields[field]:null;if(!spec||!spec.valid(value))throw new Error('Invalid enrichment update');
    const changed=db.prepare(`UPDATE movies SET ${spec.column}=? WHERE id=? AND (${spec.column} IS NULL OR TRIM(${spec.column})='')`).run(value,result.row.id).changes;
    if(!changed)continue;
    db.prepare(`INSERT INTO metadata_enrichment VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(movie_id,field) DO UPDATE SET
     source=excluded.source,source_id=excluded.source_id,source_url=excluded.source_url,value_json=excluded.value_json,evidence_json=excluded.evidence_json,checked_at=excluded.checked_at`)
     .run(result.row.id,field,source,result.sourceId,result.sourceUrl,JSON.stringify(value),JSON.stringify(result.evidence),checkedAt);
    updated++;
   }
  }
  db.exec('COMMIT');return updated;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
