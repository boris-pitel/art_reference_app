import {readFileSync} from 'node:fs';
const reviewed=JSON.parse(readFileSync(new URL('./reviewed-video-classifications.json',import.meta.url),'utf8'));
const key=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function classifySupplement(item,titles){
 const series=titles.filter(t=>t.type==='series');
 const exact=reviewed.find(r=>r.id===item.id&&r.title===item.title&&series.some(s=>s.id===r.parentSeriesId));
 if(exact)return {reason:exact.reason,parentSeriesId:exact.parentSeriesId,evidenceUrl:exact.sourceUrl};
 if(!/:|\.\.\.|…|\bSn\s*\d+\s*Ep\s*\d+/i.test(item.title))return null;
 const match=series.filter(s=>key(item.title).startsWith(key(s.title)+' ')).sort((a,b)=>b.title.length-a.title.length)[0];
 return match?{reason:'series-prefixed episode in a thematic collection; parent series represented once',parentSeriesId:match.id,evidenceUrl:match.url}:null;
}
