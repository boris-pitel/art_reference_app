import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {MODEL_KEY,dot} from '../../isearch/core.js';
import {embed} from '../../isearch/model.js';

// Separate from the subtitle/candidate index: only narrative excerpts are embedded.
export function openPlotVectors(path,{embedTexts=embed}={}){
 const db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS plot_vectors(key TEXT PRIMARY KEY,embedding BLOB NOT NULL)');
 const key=text=>createHash('sha256').update(MODEL_KEY+'|plot-only-v1|'+text).digest('hex');
 const get=db.prepare('SELECT embedding FROM plot_vectors WHERE key=?'),put=db.prepare('INSERT OR IGNORE INTO plot_vectors VALUES (?,?)');
 return {async vectors(texts){
  const values=new Map(),missing=new Map();
  for(const text of texts){const hash=key(text);if(values.has(hash)||missing.has(hash))continue;const row=get.get(hash);
   if(row){const bytes=Uint8Array.from(row.embedding);values.set(hash,new Float32Array(bytes.buffer));}else missing.set(hash,text);}
  const entries=[...missing];
  for(let start=0;start<entries.length;start+=16){const batch=entries.slice(start,start+16),embedded=await embedTexts(batch.map(([,text])=>text));
   if(embedded.length!==batch.length)throw new Error('Incomplete plot embeddings');
   for(let i=0;i<batch.length;i++){const vector=Float32Array.from(embedded[i]);values.set(batch[i][0],vector);put.run(batch[i][0],Buffer.from(vector.buffer));}}
  return {values:texts.map(text=>values.get(key(text))),misses:missing.size};
 },close(){db.close();}};
}

export async function cleanPlotCandidates(reference,docs,cache,{limit=160}={}){
 const ordered=docs.slice().sort((a,b)=>dot(reference,a.vector)-dot(reference,b.vector)).reverse();
 const selected=ordered.slice(0,limit);
 const {values,misses}=await cache.vectors(selected.map(plotComparisonText));
 return {docs:selected.map((doc,i)=>({...doc,vector:values[i]})),misses};
}

export function plotComparisonText(doc){
 const firstLine=String(doc.text||'').split('\n')[0];
 return doc.excerpt+(firstLine.startsWith('Subjects: ')?'\n'+firstLine:'');
}
