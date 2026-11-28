import {titleKey} from './parse.js';
export function episodeIdentity(title){
 const timed=/^(.*?)\s*\|\s*[^|]*\bEp\s*([0-9]+)$/i.exec(title);if(timed)return {title:timed[1].trim(),season:null,episode:Number(timed[2])};
 const named=/^(.*?):\s+.+\s+EP\s*([0-9]+)$/i.exec(title);if(named)return {title:named[1].trim(),season:null,episode:Number(named[2])};
 const match=/^(.*?)\s*(?:[-–—:,]|\s)\s*(?:(?:Series|Season|S)\s*([0-9]+)\s+)?(?:Episode|Ep)\s*([0-9]+)(?:\s*[:–—-].*)?$/i.exec(title);
 return match?{title:match[1].trim().replace(/^[0-9]+ Videos\s*-\s*/,''),season:match[2]?Number(match[2]):null,episode:Number(match[3])}:null;
}
export function groupSeries(input){const records=[],groups=new Map(),duplicates=[];
 for(const row of input){const episode=episodeIdentity(row.rawSource?.catalogue?.title||row.title);if(!episode){records.push(row);continue;}const key=titleKey(episode.title);if(!groups.has(key))groups.set(key,[]);groups.get(key).push({row,episode});}
 for(const [key,entries] of groups){entries.sort((a,b)=>(a.episode.season||1)-(b.episode.season||1)||a.episode.episode-b.episode.episode);const first=entries[0].row,years=entries.map(e=>e.row.year).filter(Boolean),seasons=new Set(entries.map(e=>e.episode.season).filter(Boolean));
 const union=field=>[...new Set(entries.flatMap(e=>Array.isArray(e.row[field])?e.row[field]:e.row[field]?[e.row[field]]:[]))];
 records.push({...first,providerMovieId:'series:'+key,title:entries[0].episode.title,contentType:'series',seasonCount:entries.every(e=>e.episode.season)?seasons.size:null,year:years.length?Math.min(...years):null,director:union('director').join(', ')||null,cast:union('cast').join(', ')||null,genres:union('genres'),runtimeMinutes:null,description:entries.map(e=>e.row.title+'\n'+(e.row.description||'')).join('\n\n'),rawSource:{...first.rawSource,grouping:'Explicit episode-labelled titles in official All Films index',episodes:entries.map(e=>({providerMovieId:e.row.providerMovieId,title:e.row.title,season:e.episode.season,episode:e.episode.episode,url:e.row.watchUrl,description:e.row.description}))}});
 for(const entry of entries.slice(1))duplicates.push({id:entry.row.providerMovieId,title:entry.row.title,url:entry.row.sourceUrl,reason:'Episode represented by series:'+key});
 }return {records,duplicates};}
