// Add fields here, independently of streaming-provider collectors.
export const fields={country:{column:'country',valid:value=>typeof value==='string'&&!!value.trim()},description:{column:'description',valid:value=>typeof value==='string'&&!!value.trim()},genres:{column:'genres_json',valid:value=>Array.isArray(value)&&value.length>0&&value.every(v=>typeof v==='string'&&!!v.trim()),serialize:JSON.stringify}};
export const missing=value=>value==null||Array.isArray(value)&&value.length===0||value==='[]'||typeof value==='string'&&(!value.trim()||value.trim().toLowerCase()==='unknown');
export async function enrichExport(records,adapter,requested=['country']){
 const rows=records.filter(row=>requested.some(field=>missing(row[field]))).map(row=>({...row,id:row.providerMovieId}));
 if(!rows.length)return {records,matched:0,review:0,errors:0};
 const results=await adapter.lookup(rows,(done,total)=>{if(done%20===0||done===total)console.log(`${adapter.id} export enrichment: ${done}/${total}`);});
 const plan=planEnrichment(results,requested),byId=new Map(plan.map(p=>[p.row.id,p]));
 return {records:records.map(row=>{
  const match=byId.get(row.providerMovieId);if(!match||!Object.keys(match.updates).length)return row;
  return {...row,...match.updates,rawSource:{...row.rawSource,enrichment:{...row.rawSource?.enrichment,[adapter.id]:{
   sourceId:match.sourceId,sourceUrl:match.sourceUrl,values:match.updates,evidence:match.evidence,checkedAt:new Date().toISOString()}}}};
 }),matched:plan.filter(p=>Object.keys(p.updates).length).length,review:plan.filter(p=>p.status==='needs-review').length,errors:plan.filter(p=>p.status==='error').length};
}
export function planEnrichment(results,requested){
 for(const field of requested)if(!Object.hasOwn(fields,field))throw new Error(`Unsupported enrichment field: ${field}`);
 return results.map(result=>{
  const updates={};if(result.status==='matched')for(const field of requested){const value=result.values?.[field];if(missing(result.row[fields[field].column]??result.row[field])&&!missing(value)&&fields[field].valid(value))updates[field]=value;}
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
    const changed=db.prepare(`UPDATE movies SET ${spec.column}=? WHERE id=? AND (${spec.column} IS NULL OR TRIM(${spec.column})='' OR LOWER(TRIM(${spec.column}))='unknown' ${field==='genres'?`OR TRIM(${spec.column})='[]'`:''})`).run(spec.serialize?spec.serialize(value):value,result.row.id).changes;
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
