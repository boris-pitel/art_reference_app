import {parseHtml,all,first,hasClass,text} from '../dafilms/html.js';

const unique=values=>[...new Set(values.filter(Boolean))];
const compact=value=>value.replace(/[ \t]+/g,' ').trim();
const label=value=>compact(value).toLowerCase().replace(/\b\p{L}/gu,c=>c.toUpperCase());
const countries=new Map(),languages=new Map();
for(const [type,map] of [['region',countries],['language',languages]]){
 const names=new Intl.DisplayNames(['en'],{type});
 for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){
  const code=String.fromCharCode(a,b),name=names.of(type==='language'?code.toLowerCase():code);
  if(name.toUpperCase()!==code)map.set(name.toUpperCase(),name);
 }
}
for(const [alias,name] of Object.entries({'UK':'United Kingdom','U.K.':'United Kingdom','USA':'United States','U.S.A.':'United States','THE NETHERLANDS':'Netherlands','TURKEY':'Türkiye','CZECH REPUBLIC':'Czechia','SOUTH KOREA':'South Korea','WALES':'Wales','SCOTLAND':'Scotland'}))countries.set(alias,name);
languages.set('FLEMISH','Flemish');
languages.set('GAELIC','Gaelic');
function names(value,map){
 const full=map.get(compact(value).toUpperCase());if(full)return [full];
 const parts=value.split(/\s*(?:,|\/|&|\band\b)\s*/i).map(x=>map.get(compact(x).toUpperCase()));
 return parts.length&&parts.every(Boolean)?unique(parts):[];
}
export const normalizeCountryLabel=value=>typeof value==='string'?names(value,countries).join(' / ')||null:null;
export const normalizeGenreLabel=value=>typeof value==='string'&&value.trim()?(/^DRAMA\s*-\s*CRIME$/i.test(value.trim())?'Crime Drama':label(value)):null;
function lines(node){
 if(!node)return '';if(typeof node==='string')return node;
 if(node.tag==='br')return '\n';
 return node.children.map(lines).join('')+(/^(p|div|li)$/.test(node.tag)?'\n':'');
}
function narrative(node){
 let ended=false;
 function visit(n){
  if(ended)return '';if(typeof n==='string')return n;
  const metadataHeading=/^(?:tags|crew|cast|genres?|release date|rating)$/i.test(text(n));
  if(n.attrs['data-meta-field-name']||hasClass(n,'meta-data-info')||metadataHeading&&/^(b|strong|h[1-6]|div|p)$/.test(n.tag)){ended=true;return '';}
  if(n.tag==='br')return '\n';
  return n.children.map(visit).join('')+(/^(p|div|li)$/.test(n.tag)?'\n':'');
 }
 return node?visit(node).trim():'';
}
function splitDescription(value){
 const source=value.replace(/\r\n?/g,'\n').trim();
 const firstLine=source.split('\n')[0].trim();
 if(!firstLine.includes('|'))return {header:null,parts:[],plot:source};
 let header=firstLine,rest=source.slice(source.indexOf('\n')<0?source.length:source.indexOf('\n')+1).trim();
 // Some official pages wrap the final rating and/or year after a pipe.
 const continuation=/^((?:TV[- ](?:Y7?(?:-FV)?|G|PG|14|MA)\s*\|\s*)?(?:18|19|20)\d{2})(?:\s*\n|$)/i.exec(rest);
 if(/\|\s*$/.test(header)&&continuation){
  header+=' '+continuation[1];rest=rest.slice(continuation[0].length).trim();
 }
 const parts=header.split('|').map(compact).filter(Boolean);
 // A published header uses capital I in place of the first pipe. Repair only
 // when its right side is an explicit, recognized country; retain raw header.
 const misplaced=/^(.*?)\s+I\s+([^|]+)$/.exec(parts[0]||'');
 if(misplaced&&normalizeCountryLabel(misplaced[2]))parts.splice(0,1,compact(misplaced[1]),compact(misplaced[2]));
 return {header,parts,plot:rest};
}

// Identity and film/series classification are deliberately handled by parseDetails.
export function metadata(html,item={}){
 const d=parseHtml(html),meta=name=>first(d,n=>n.tag==='meta'&&(n.attrs.name===name||n.attrs.property===name))?.attrs.content?.trim();
 const truncated=first(d,n=>Object.hasOwn(n.attrs,'data-truncate'));
 const visible=first(d,n=>hasClass(n,'collection-description'))||first(d,n=>hasClass(n,'video-description'));
 const visibleDescription=(visible?lines(visible):narrative(truncated)).trim(),metaDescription=meta('description')||meta('og:description')||'';
 const selected=visibleDescription||metaDescription,parsed=splitDescription(selected);
 const parts=parsed.parts,yearPart=parts.find(x=>/^(?:18|19|20)\d{2}$/.test(x));
 const countryParts=parts.map(x=>names(x,countries)),countryValues=unique(countryParts.flat());
 const spoken=[],subtitles=[],languageParts=new Set();
 for(const [index,part] of parts.entries()){
  const match=/^(.*?)\s+WITH\s+(.*?)\s+(?:SUBTITLES|CAPTIONS)$/i.exec(part),dubbed=/^(?:DUBBED\s+)?IN\s+(.+)$/i.exec(part);
  if(match){spoken.push(...names(match[1],languages));subtitles.push(...names(match[2],languages));languageParts.add(part);}
  else if(dubbed){spoken.push(...names(dubbed[1],languages));languageParts.add(part);}
  else {const found=names(part,languages);if(found.length){if(index!==1)spoken.push(...found);languageParts.add(part);}}
 }
 const facts={};for(const node of all(d,n=>n.attrs['data-meta-field-name'])){
  const key=node.attrs['data-meta-field-name'].toLowerCase(),value=node.attrs['data-meta-field-value']?.trim();if(value)(facts[key]??=[]).push(value);
 }
 const explicitDirectors=all(d,n=>n.children.some(c=>typeof c!=='string'&&c.tag==='span'&&/^director$/i.test(text(c)))).flatMap(n=>all(n,x=>x.attrs['data-meta-field-name']==='crew').map(x=>x.attrs['data-meta-field-value']));
 const genreParts=parts.filter((part,index)=>!countryParts[index].length&&!languageParts.has(part)&&!/^TV[- ]|^(?:18|19|20)\d{2}$|^(?:NR|PG(?:-13)?|R|G|NOT RATED)$/i.test(part)&&/\b(?:crime|fiction|drama|comedy|thriller|mystery|documentary|horror|romance|romantic|action|adventure|animation|fantasy|history|historical|war|western|sci[- ]fi)\b/i.test(part));
 // The pipe header supplies genre labels; never infer a genre from plot words or collection membership.
 const genres=unique([...genreParts,...(facts.genres||[]),...(facts.genre||[])].map(normalizeGenreLabel));
 const description=parsed.plot||null;
 return {year:yearPart?Number(yearPart):null,country:countryValues.join(' / ')||null,
  director:unique([...(facts.directors||[]),...(facts.director||[]),...explicitDirectors]).join(', ')||null,
  cast:unique([...(facts.casts||[]),...(facts.cast||[])]).join(', ')||null,
  genres,spokenLanguages:unique(spoken).length?unique(spoken):null,subtitles:unique(subtitles).join(', ')||null,
  description,posterUrl:meta('og:image')||null,
  rawMetadata:{header:parsed.header,metadata:facts,descriptionSource:visibleDescription?'visible_description':'meta_description',unrecognizedCountryLabels:parts.length>1&&!countryParts[1]?.length?[parts[1]]:[],yearMeaning:'Provider-supplied title year; not independently verified original premiere'}};
}
