import {parseHtml,all,first,text,hasClass} from '../dafilms/html.js';
const countryLabels=new Map();const labels=new Intl.DisplayNames(['fr'],{type:'region'}),english=new Intl.DisplayNames(['en'],{type:'region'});for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const code=String.fromCharCode(a,b);try{const label=labels.of(code);if(label!==code)countryLabels.set(label,english.of(code));}catch{}}
export function catalogueLinks(html){
 const root=parseHtml(html),byUrl=new Map();
 for(const n of all(root,n=>n.tag==='a'&&/^film\/\d+-/.test(n.attrs.href||''))){const url=new URL(n.attrs.href,base).href,unavailable=/Film indisponible/i.test(text(n));const card={url,unavailable,poster:first(n,c=>c.tag==='img')?.attrs.src};if(byUrl.has(url)&&byUrl.get(url).unavailable!==unavailable)throw new Error('Conflicting HENRI availability');byUrl.set(url,card);}
 if(!byUrl.size)throw new Error('Empty HENRI catalogue');return [...byUrl.values()];
}
const base='https://www.cinematheque.fr/henri/';
export function collectionLinks(html,collection='otar-iosseliani'){
 const marker=new RegExp('<h2\\b[^>]*\\bid=["\']?'+collection+'["\']?[^>]*>','i').exec(html);
 if(!marker)throw new Error('HENRI collection not found');
 const tail=html.slice(marker.index+marker[0].length),block=tail.split(/<h2\b/i)[0],root=parseHtml(block);
 const links=all(root,n=>n.tag==='a'&&/^film\/\d+-/.test(n.attrs.href||''));
 const rows=links.map(n=>({url:new URL(n.attrs.href,base).href,unavailable:/Film indisponible/i.test(text(n)),poster:first(n,c=>c.tag==='img')?.attrs.src}));
 if(!rows.length||new Set(rows.map(r=>r.url)).size!==rows.length)throw new Error('Empty or duplicate HENRI collection');
 return rows;
}
export function parseFilm(html,url,checkedAt,card={}){
 const target=new URL(url);if(target.origin!=='https://www.cinematheque.fr'||!/^\/henri\/film\/\d+-[^/]+\/$/.test(target.pathname))throw new Error('Invalid HENRI film URL');
 const root=parseHtml(html),article=first(root,n=>n.tag==='article');if(!article)throw new Error('Missing HENRI film details');
 const title=text(first(article,n=>n.tag==='h1')),director=text(first(article,n=>hasClass(n,'realisateurs')));
 const facts=all(article,n=>n.tag==='div').map(text).find(t=>/^(?:.+? \/ )?(?:c\. )?\d{4}(?:[-–]\d{4})? \/ \d{1,3}:\d{2}(?::\d{2})?(?: |$)/.test(t));
 const match=/^(?:(.+?) \/ )?((?:c\. )?\d{4}(?:[-–]\d{4})?) \/ (\d{1,3}:\d{2}(?::\d{2})?)(?: \/ (.*))?$/.exec(facts||'');
 const frame=first(root,n=>n.tag==='iframe'&&n.attrs.src?.startsWith('https://player.vimeo.com/video/'));
 if(!title||!director||!match||!frame||card.unavailable||/Film indisponible/i.test(text(article)))throw new Error('Incomplete or unavailable HENRI film');
 const year=Number(match[2].match(/\d{4}/)[0]);if(!decodeURIComponent(target.pathname).includes('-'+year))throw new Error('HENRI year mismatch');
 const body=text(article),version=match[4]||'',seconds=match[3].split(':').reduce((total,n)=>total*60+Number(n),0);
 const noSubtitles=/non sous-titrée|dialogue du film n'est pas sous-titré/i.test(body);
 const subtitles=/sous-titres anglais|English subtitles/i.test(version)?'English':/VOSTF/.test(version)?'French':noSubtitles?'None (as requested by the director)':null;
 return {providerId:'henri',providerMovieId:target.pathname.match(/\/film\/(\d+)/)[1],title,year,director,country:!match[1]?null:match[1]==='URSS (Géorgie)'?'Soviet Union / Georgia':match[1].split(/\s*,\s*|\s*\/\s*/).map(c=>countryLabels.get(c)||({'URSS':'Soviet Union','Tchécoslovaquie':'Czechoslovakia','Yougoslavie':'Yugoslavia','RFA':'West Germany','RDA':'East Germany'}[c])||c).join(' / '),durationSeconds:seconds,runtimeMinutes:Math.max(1,Math.round(seconds/60)),description:text(first(article,n=>hasClass(n,'synopsis')))||null,cast:text(first(article,n=>hasClass(n,'interpretes')))||null,subtitles,languageSubtitles:[version,noSubtitles?'Original version; no subtitles by director request':null].filter(Boolean).join(' · ')||null,posterUrl:card.poster||null,contentType:'film',watchUrl:url,sourceUrl:url,checkedAt,detailsStatus:'free_official_player_region_unverified',offers:[],rawSource:{collection:card.collection||'catalogue',productionLabel:match[1],yearLabel:match[2],playerUrl:frame.attrs.src,sourceUrl:url,playback:'Official free embedded player; US playback not individually verified'}};
}
