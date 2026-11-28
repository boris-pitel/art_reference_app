import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {openDatabase} from '../core/database.js';
import {fields,missing,planEnrichment,applyEnrichment} from './core.js';
import {createWikidata} from './wikidata.js';
import {createBfiReleases} from './bfi-releases.js';
import {createBfiFilms} from './bfi-films.js';
const sources={wikidata:createWikidata,bfi_releases:createBfiReleases,bfi_films:createBfiFilms};

export async function enrich(providerId,options,root){
 if(options[options.indexOf('--source')+1]==='tmdb')return (await import('./tmdb-run.js')).runTmdb(options,root,providerId);
 let source='wikidata',requested=['country'],apply=false,limit=null,database=resolve(root,'data/movies.sqlite');
 for(let i=0;i<options.length;i++){
  if(options[i]==='--source')source=options[++i];else if(options[i]==='--fields')requested=options[++i].split(',');
  else if(options[i]==='--apply')apply=true;else if(options[i]==='--limit')limit=Number(options[++i]);
  else if(options[i]==='--db')database=resolve(options[++i]);else throw new Error('Unknown enrichment option '+options[i]);
 }
 if(!Object.hasOwn(sources,source))throw new Error('Unknown metadata source');
 if(limit!=null&&(!Number.isInteger(limit)||limit<1))throw new Error('Invalid limit');
 for(const field of requested)if(!Object.hasOwn(fields,field))throw new Error('Unsupported field '+field);
 const db=openDatabase(database);
 try{
  if(!db.prepare('SELECT id FROM providers WHERE id=?').get(providerId))throw new Error('Provider not imported');
  const rows=db.prepare('SELECT DISTINCT m.* FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE p.provider_id=? ORDER BY m.id').all(providerId)
   .filter(row=>requested.some(field=>missing(row[fields[field].column])));
  const selected=limit?rows.slice(0,limit):rows;
  console.log(`Enriching ${selected.length} ${providerId} records; missing fields: ${requested.join(', ')}`);
  const adapter=sources[source](resolve(root,'data/enrichment-cache',source));
  const results=selected.length?await adapter.lookup(selected,(done,total)=>{if(done%20===0||done===total)console.log(`${source} lookups: ${done}/${total}`);}):[];
  const plan=planEnrichment(results,requested),checkedAt=new Date().toISOString();
  const backupPath=apply&&plan.some(p=>Object.keys(p.updates).length)?`${database}.pre-enrichment-${Date.now()}.sqlite`:null;
  if(backupPath)await backup(db,backupPath);
  const updated=apply?applyEnrichment(db,plan,source,checkedAt):0;
  const report={providerId,source,fields:requested,checkedAt,applied:apply,updated,matched:plan.filter(p=>Object.keys(p.updates).length).length,
   review:plan.filter(p=>p.status==='needs-review').length,errors:plan.filter(p=>p.status==='error').length,backupPath,records:plan};
  await mkdir(resolve(root,'data'),{recursive:true});
  const output=resolve(root,'data',`${providerId}_enrichment_${source}${limit?'_sample':''}.json`);await writeFile(output,JSON.stringify(report,null,2)+'\n');
  const columns=['movieId','title','year','director',...requested,'status','reason','sourceUrl'];
  const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  const csv=plan.map(p=>({movieId:p.row.id,title:p.row.title,year:p.row.year,director:p.row.director,
   ...Object.fromEntries(requested.map(field=>[field,p.updates[field]??p.row[fields[field].column]])),status:p.status,reason:p.reason,sourceUrl:p.sourceUrl}));
  await writeFile(output.replace(/\.json$/,'.csv'),[columns.join(','),...csv.map(row=>columns.map(c=>quote(row[c])).join(','))].join('\r\n')+'\r\n');
  console.log(JSON.stringify({updated,matched:report.matched,review:report.review,errors:report.errors,report:output},null,2));
 }finally{db.close();}
}
