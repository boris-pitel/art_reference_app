import {readFileSync} from 'node:fs';
const reviewed=JSON.parse(readFileSync(new URL('./reviewed-corrections.json',import.meta.url),'utf8'));
export function cleanLabel(value){
 if(typeof value!=='string')return value;
 let text=value;
 if(/[ÃÂ]/.test(text)&&[...text].every(c=>c.charCodeAt(0)<=255)){
  try{const decoded=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(text,'latin1'));
   if(!/[ÃÂ\uFFFD]/.test(decoded)&&Buffer.from(decoded,'utf8').toString('latin1')===text)text=decoded;
  }catch{}
 }
 return text.replace(/\s+/g,' ').trim();
}
export function normalizeMetadata(input){
 const row={...input},changes=[];
 for(const field of ['title','director']){
  const value=cleanLabel(row[field]);if(value!==row[field]){changes.push({field,from:row[field],to:value,sourceUrl:row.sourceUrl||row.watchUrl,reason:'Reversible UTF-8 text repair / whitespace normalization'});row[field]=value;}
 }
 for(const correction of reviewed){
  if(row.providerId===correction.providerId&&row.providerMovieId===correction.providerMovieId&&row.title===correction.title&&row.year===correction.year&&row[correction.field]===correction.from){
   changes.push({...correction});row[correction.field]=correction.to;
  }
 }
 if(changes.length){
  const history=[...row.rawSource?.metadataCorrections||[]];
  for(const change of changes)if(!history.some(c=>c.field===change.field&&c.from===change.from&&c.to===change.to))history.push(change);
  row.rawSource={...row.rawSource,metadataCorrections:history};
 }
 return row;
}
