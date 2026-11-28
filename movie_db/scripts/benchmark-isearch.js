import {writeFile} from 'node:fs/promises';
const cases=[
 {q:"They're coming to get you Barbara"},
 {q:'The last man who said that to me was Archie Leach'},
 {q:'There comes one of them now'},
 {q:'a lonely woman walking along the coast'},
 {q:'a quiet melancholy story about grief and memory'},
 {q:'red snake'},
 {q:'holocaust',director:'Ingmar Bergman'},
 {q:'a child suffering from amnesia'},
 {q:'a lonely woman on the coast in Sweden'},
 {q:'family secrets and a difficult marriage',list:'to-watch'},
];
const rows=[];
for(const filters of cases){
 const start=performance.now(),response=await fetch('http://127.0.0.1:4318/api/isearch?'+new URLSearchParams(filters),{signal:AbortSignal.timeout(90000)}),result=await response.json();
 const row={filters,status:response.status,ms:Math.round(performance.now()-start),...result};rows.push(row);
 console.log(JSON.stringify({q:filters.q,status:response.status,ms:row.ms,first:result.results?.[0]?.id,matched:result.matched,retrieval:result.retrieval}));
}
await writeFile(process.argv[2]||'data/isearch-benchmark.json',JSON.stringify(rows,null,2));
if(rows.some(row=>row.status!==200))process.exitCode=1;
