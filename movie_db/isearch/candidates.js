// Additional retrieval routes may add candidates, never silently replace the
// baseline set. The extra budget applies only to newly discovered works.
export function retainBaselineCandidates(pool,baselineIds,workKey=id=>id,{additionalLimit=40}={}){
 if(!Number.isSafeInteger(additionalLimit)||additionalLimit<0)throw new Error('Invalid additional candidate limit');
 const protectedKeys=new Set(baselineIds.map(workKey));
 const unique=new Map();
 for(const row of pool){const key=workKey(row.id),old=unique.get(key);if(!old||row.weight>old.weight)unique.set(key,row);}
 const sorted=[...unique.values()].sort((a,b)=>b.weight-a.weight||a.id-b.id);
 const extras=new Set(sorted.filter(row=>!protectedKeys.has(workKey(row.id))).slice(0,additionalLimit).map(row=>workKey(row.id)));
 const retained=sorted.filter(row=>protectedKeys.has(workKey(row.id))||extras.has(workKey(row.id)));
 if(protectedKeys.size&&[...protectedKeys].some(key=>!unique.has(key)))throw new Error('Baseline candidate missing from the merged pool');
 return retained;
}
