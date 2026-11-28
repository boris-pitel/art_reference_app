import {parseHtml,all,first,text,hasClass} from '../dafilms/html.js';
export const host='https://www.mosfilm.ru';
export function sourceUrl(value){const url=new URL(value,host);if(url.origin!==host||!url.pathname.startsWith('/cinema/films/')||url.username||url.password||url.hash)throw new Error('Unexpected Mosfilm URL');return url.href;}
export function parsePage(payload){
 if(typeof payload?.content!=='string'||typeof payload.totalResult!=='string'||typeof payload.btnMore!=='boolean')throw new Error('Invalid Mosfilm catalogue response');
 const total=Number(payload.totalResult.match(/^([0-9]+)/)?.[1]);if(!total)throw new Error('Missing Mosfilm total');
 const doc=parseHtml(payload.content),items=all(doc,n=>n.tag==='a'&&hasClass(n,'catalog-list__card')).map(n=>{const url=sourceUrl(n.attrs.href),title=text(first(n,x=>hasClass(x,'card-shiny__title'))),img=first(n,x=>x.tag==='img');if(!title)throw new Error('Missing catalogue title');return {id:new URL(url).pathname.split('/').filter(Boolean).at(-1),url,title,posterUrl:img?new URL(img.attrs['data-src']||img.attrs.src,host).href:null};});
 if(new Set(items.map(i=>i.id)).size!==items.length)throw new Error('Duplicate Mosfilm page item');return {total,items,more:payload.btnMore};
}
const subtitleLabels={'русские':'Russian','английские':'English','немецкие':'German','испанские':'Spanish','французские':'French','итальянские':'Italian','болгарские':'Bulgarian','сербские':'Serbian'};
const genreMap={'агитфильм':'Propaganda','балет':'Ballet','биографический':'Biography','боевик':'Action','вестерн':'Western','военный':'War','детектив':'Mystery','детский':"Children's",'документальный':'Documentary','драма':'Drama','революционный':'History','исторический':'History','киноповесть':'Drama','комедия':'Comedy','криминальный':'Crime','мелодрама':'Melodrama','музыкальный':'Music','мюзикл':'Musical','приключения':'Adventure','притча':'Parable','сатира':'Satire','семейный':'Family','спортивный':'Sports','публицистический':'Documentary','телеспектакль':'Theatre','трагикомедия':'Comedy Drama','триллер':'Thriller','ужасы':'Horror','фантастика':'Science Fiction','фильм-катастрофа':'Disaster','фильм-концерт':'Concert','фильм-опера':'Opera','фильм-сказка':'Fantasy','фэнтези':'Fantasy'};
export function parseFilm(html,item,checkedAt){
 const doc=parseHtml(html),main=first(doc,n=>hasClass(n,'lead-movie'));if(!main)throw new Error('Missing Mosfilm film section');
 const title=text(first(main,n=>n.tag==='h1'));if(!title||title!==item.title)throw new Error('Mosfilm title mismatch');
 const facts={};for(const node of all(main,n=>hasClass(n,'lead-movie__item'))){const key=text(first(node,n=>hasClass(n,'lead-movie__item-title'))).replace(/:$/,'');const val=first(node,n=>hasClass(n,'lead-movie__item-list')||hasClass(n,'lead-movie__item-value'));if(key&&val)facts[key]=text(val).replace(/\s+,/g,',');}
 const watch=first(main,n=>n.attrs['data-btn-modal']&&/Смотреть (фильм|сериал)/i.test(text(n)));
 const modal=watch&&first(doc,n=>n.attrs.id===watch.attrs['data-btn-modal']);
 const players=(modal?all(modal,n=>n.attrs['data-tab-src']):[]).map(n=>n.attrs['data-tab-src']).filter(u=>/^https:\/\//.test(u));
 if(!players.length)return {excluded:true,id:item.id,title,sourceUrl:item.url,reason:'Catalogue entry has no published full-film player source'};
 const year=Number(facts['Дата выхода']?.match(/(?:18|19|20)[0-9]{2}/)?.[0])||null;
 const genreRaw=facts['Жанры']||'',genres=genreRaw.split(/,|;/).map(s=>s.replace(/\u00ad/g,'').trim()).filter(Boolean).map(g=>genreMap[g.toLowerCase()]||g);
 const description=text(first(main,n=>hasClass(n,'lead-movie__descriptions')))||null;
 const cover=first(main,n=>hasClass(n,'lead-movie__cover'));const poster=cover&&first(cover,n=>n.tag==='img'&&(n.attrs['data-src']||n.attrs.src));
 const runtime=Number(facts['Длительность']?.match(/[0-9]+/)?.[0])||null;
 const kind=[facts['Вид'],facts['Метраж']].filter(Boolean).join(' ');const series=/телесериал|телевизионный сериал|многосерийный телефильм/i.test(title+' '+kind+' '+(description||''))||(/телефильм/i.test(kind)&&Number(facts['Количество серий'])>2);
 return {providerId:'mosfilm',providerMovieId:item.id,title,year,director:facts['Режиссёры']||facts['Режиссеры']||null,cast:facts['Актеры']||facts['Актёры']||null,country:facts['Страна']||null,subtitles:facts['Субтитры']?facts['Субтитры'].split(',').map(v=>subtitleLabels[v.trim().toLowerCase()]||v.trim()).join(', '):null,genres,description,runtimeMinutes:runtime,contentType:series?'series':'film',posterUrl:item.posterUrl||(poster?new URL(poster.attrs['data-src']||poster.attrs.src,host).href:null),watchUrl:item.url,sourceUrl:item.url,checkedAt,offers:[],detailsStatus:'official_player_links_region_unverified',rawSource:{facts,playerUrls:players,scope:'official catalogue; requires published player source',metadataLanguage:'ru'}};
}
