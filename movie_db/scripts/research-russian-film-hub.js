import {writeFile,readFile,mkdir} from 'node:fs/promises';
import {parseHtml,all,first,text,hasClass} from '../providers/dafilms/html.js';
const root='output/russian-film-hub';await mkdir(root,{recursive:true});
const url='https://russianfilmhub.com/movies/';
const r=await fetch(url,{signal:AbortSignal.timeout(30000)}),h=await r.text();await writeFile(root+'/archive.html',h);
console.log(JSON.stringify({status:r.status,length:h.length,pagination:[...h.matchAll(/href="([^"]*(?:page\/[0-9]+|wp-json)[^"]*)"/g)].map(x=>x[1]).slice(-20),articles:h.match(/<article[^>]*>/g)?.slice(0,2)}));
const count=Number(h.match(/Page 1 of (\d+)/)?.[1]);if(!count||count>30)throw Error('Unexpected archive pagination');
const pages=[h];
for(let page=2;page<=count;page++){
 const path=root+'/archive-'+page+'.html';let html;
 try{html=await readFile(path,'utf8');}catch{const r=await fetch(url+'page/'+page+'/',{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Archive HTTP '+r.status);html=await r.text();await writeFile(path,html);}
 pages.push(html);
}
const films=new Map();
for(const html of pages){const doc=parseHtml(html);for(const item of all(doc,n=>n.tag==='article'&&hasClass(n,'item'))){
 const a=first(item,n=>n.tag==='a'&&n.attrs.href?.startsWith(url)),title=text(first(item,n=>n.tag==='h3'));
 const data=first(item,n=>hasClass(n,'data')),year=Number(text(first(data||item,n=>n.tag==='span'&&!n.attrs.class)).match(/\b(?:18|19|20)\d{2}\b/)?.[0]);
 if(a&&title&&year>=1890&&year<=2030)films.set(a.attrs.href,{url:a.attrs.href,title,year});
}}
await writeFile(root+'/catalogue.json',JSON.stringify([...films.values()],null,2));
console.log(JSON.stringify({pages:pages.length,titles:films.size,sample:[...films.values()].slice(0,5)}));
const detail=await fetch('https://russianfilmhub.com/movies/the-flight-1970/').then(r=>r.text());await writeFile(root+'/sample.html',detail);
console.log(JSON.stringify({iframes:[...detail.matchAll(/<iframe[^>]*>/g)].map(x=>x[0]).slice(0,6),tmdb:detail.match(/(?:themoviedb|imdb)[^\s<>"']*/g)?.slice(0,10),video:detail.match(/.{0,100}(?:youtube|player-option|dooplay_player|embed|player_ajax).{0,180}/g)?.slice(0,15)}));
