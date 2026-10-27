import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {decode} from '../providers/kino/parse.js';
import {normalize} from './wikidata.js';

const website='https://www.bfi.org.uk';
// Public programme relationship exposed by the official release pages.
const catalogue='https://core-cms.bfi.org.uk/api/show?filter%5Bprogramme.id%5D=e10a64c4-86a8-448c-969f-97a2132666db&page%5Blimit%5D=50';
const aliases={UK:'United Kingdom',USA:'United States',US:'United States',USSR:'Soviet Union',UAE:'United Arab Emirates'};
const countries=new Set(['United Kingdom','United States','Soviet Union','United Arab Emirates','France','Italy','Germany','West Germany','East Germany','Spain','Portugal','Ireland','Belgium','Netherlands','Luxembourg','Austria','Switzerland','Sweden','Norway','Denmark','Finland','Iceland','Poland','Czechoslovakia','Czech Republic','Hungary','Romania','Bulgaria','Yugoslavia','Russia','Ukraine','Greece','Turkey','Japan','China','Hong Kong','Taiwan','South Korea','India','Pakistan','Bangladesh','Sri Lanka','Iran','Israel','Palestine','Lebanon','Egypt','Algeria','Tunisia','Morocco','Senegal','Nigeria','South Africa','Australia','New Zealand','Canada','Mexico','Brazil','Argentina','Chile','Colombia','Peru','Cuba','Thailand','Vietnam','Philippines','Indonesia','Malaysia','Singapore','Slovenia','Croatia','Serbia','Latvia','Lithuania','Estonia','Georgia','Armenia']);
function plain(html){return decode(html.replace(/<br\s*\/?\s*>|<\/(?:p|div|li)>/gi,'\n').replace(/<[^>]*>/g,'')).replaceAll('\u00a0',' ').trim();}
export function parseCredits(body){
 const section=/<h[2-6]\b[^>]*>\s*Credits\s*<\/h[2-6]>([\s\S]*?)(?=<h[1-6]\b|$)/i.exec(body)?.[1];
 if(!section)return null;
 const lines=plain(section).split(/\n+/).map(s=>s.trim()).filter(Boolean);
 const line=lines.find(s=>/^.+?\s+(?:18|19|20)\d{2}(?:\s*[-–]\s*\d{2,4})?(?:\s*[,;.]?\s*)$/.test(s));
 if(!line)return null;
 const match=/^(.+?)\s+((?:18|19|20)\d{2}(?:\s*[-–]\s*\d{2,4})?)/.exec(line);
 const values=match[1].split(/\s*[/,;]\s*/).map(c=>aliases[c]||c.trim());
 if(!values.length||values.some(c=>!countries.has(c)))return null;
 const directors=lines.find(s=>/^Dirs?\.?\s+/i.test(s))?.replace(/^Dirs?\.?\s+/i,'')||null;
 return {country:[...new Set(values)].join(' / '),originalYears:match[2],directors,creditsLines:lines};
}
const titleKey=title=>normalize(title.replace(/\s*\((?:4K\s+)?restor(?:ation|ed)\)\s*$/i,''));
function yearMatches(row,candidate){
 if(!row.year||!candidate.credits)return false;
 const years=candidate.credits.originalYears.split(/\s*[-–]\s*/),original=Number(years[0]);
 const end=years[1]?Number(years[1].length===2?years[0].slice(0,2)+years[1]:years[1]):original;
 return row.year>=original-1&&row.year<=end+1||candidate.restoration&&Number(candidate.publishedAt?.slice(0,4))===row.year;
}
export function matchRelease(row,candidates){
 const directors=String(row.director||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize).filter(Boolean);
 if(!directors.length)return {status:'needs-review',reason:'Missing director for BFI release verification'};
 const matches=candidates.filter(c=>titleKey(c.title)===titleKey(row.title)&&c.credits?.country&&yearMatches(row,c)&&
  directors.every(d=>String(c.credits.directors||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize).includes(d)));
 if(matches.length!==1)return {status:'needs-review',reason:matches.length?'Multiple BFI release matches':'No unique BFI release title/director/date match'};
 const c=matches[0];
 // Release/restoration dates may differ from original production dates. Keep both as evidence.
 return {status:'matched',reason:'Exact normalized BFI release title and all listed directors; country explicitly stated in Credits',sourceId:c.id,sourceUrl:c.url,
  values:{country:c.credits.country},evidence:{title:c.title,director:row.director,catalogueYear:row.year,originalYears:c.credits.originalYears,restoration:c.restoration,publishedAt:c.publishedAt,credits:c.credits.creditsLines,updatedAt:c.updatedAt}};
}
export function createBfiReleases(cacheDirectory){
 async function get(url){
  const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='core-cms.bfi.org.uk'||u.pathname!=='/api/show')throw new Error('Unexpected BFI catalogue URL');
  const path=resolve(cacheDirectory,createHash('sha256').update(url).digest('hex')+'.json');
  try{const saved=JSON.parse(await readFile(path,'utf8'));if(Date.now()-Date.parse(saved.checkedAt)<86400000)return saved.data;}catch{}
  for(let attempt=0;attempt<3;attempt++){
   const r=await fetch(url,{signal:AbortSignal.timeout(45000),headers:{'User-Agent':'MovieCatalogue/1.0 (https://github.com/boris-pitel/art_reference_app)'}});
   if(r.status===429||r.status===503){const value=r.headers.get('retry-after');const wait=/^\d+$/.test(value||'')?Number(value)*1000:Date.parse(value)-Date.now();if(attempt===2)throw new Error('BFI catalogue rate limited');console.log('BFI catalogue cooldown; progress is cached.');await delay(Math.max(5000,Number.isFinite(wait)?wait:10000));continue;}
   if(!r.ok)throw new Error(`BFI catalogue HTTP ${r.status}`);
   const data=await r.json();if(data.errors||!Array.isArray(data.data))throw new Error('Malformed BFI release catalogue');
   await mkdir(cacheDirectory,{recursive:true});await writeFile(path+'.tmp',JSON.stringify({checkedAt:new Date().toISOString(),data}));await rename(path+'.tmp',path);await delay(300);return data;
  }
 }
 return {id:'bfi_releases',async lookup(rows,progress=()=>{}){
  const candidates=[],seen=new Set(),ids=new Set();let url=catalogue;
  while(url){if(seen.has(url)||seen.size>=30)throw new Error('Repeated or excessive BFI catalogue pagination');seen.add(url);
   const page=await get(url);
   for(const item of page.data){
    if(ids.has(item.id))throw new Error('Duplicate BFI release catalogue ID');ids.add(item.id);
    const a=item.attributes;if(!a?.published||!a.path?.startsWith('/bfi-film-releases/'))continue;
    const pageUrl=new URL(a.path,website);if(pageUrl.origin!==website)throw new Error('Unexpected BFI release page');
    candidates.push({id:item.id,title:a.title,url:pageUrl.href,updatedAt:a.updatedDate,publishedAt:a.publishedDate,restoration:/\brestor(?:ed|ation|ations)\b/i.test(plain(a.body||'')),credits:parseCredits(a.body||'')});
   }
   url=page.links?.next?.href||null;
  }
  console.log(`BFI release catalogue: ${candidates.length} published pages across ${seen.size} API pages`);
  return rows.map((row,i)=>{progress(i+1,rows.length);return {row,...matchRelease(row,candidates)};});
 }};
}
