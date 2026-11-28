import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {catalogueLinks,parseFilm} from './parse.js';
export async function collect(options=[]){
 if(options.some(o=>o!=='--cached'))throw new Error('Only --cached is supported');const cached=options.includes('--cached');
 const data=fileURLToPath(new URL('../../data/henri/',import.meta.url));await mkdir(data,{recursive:true});
 const checkedAt=cached?JSON.parse(await readFile(new URL('../../data/henri_movies.json',import.meta.url),'utf8')).checkedAt:new Date().toISOString();
 async function get(url,file){if(cached)return readFile(data+'/'+file,'utf8');const response=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('HENRI HTTP '+response.status);const html=await response.text();await writeFile(data+'/'+file,html);return html;}
 const html=await get('https://www.cinematheque.fr/henri/','catalogue.html'),links=catalogueLinks(html),movies=[],excluded=[],failures=[];
 let next=0,done=0;await Promise.all(Array.from({length:4},async()=>{while(next<links.length){const link=links[next++];if(link.unavailable){excluded.push(link);continue;}const id=link.url.match(/\/film\/(\d+)/)[1];try{movies.push(parseFilm(await get(link.url,id+'.html'),link.url,checkedAt,link));}catch(error){failures.push({url:link.url,error:error.message});}done++;if(done%40===0)console.log('Checked '+done+' available film pages');}}));
 movies.sort((a,b)=>Number(a.providerMovieId)-Number(b.providerMovieId));
 const output={providerId:'henri',scope:'catalogue',complete:failures.length===0,checkedAt,discovered:links.length,excluded,failures,movies};
 await writeFile(new URL('../../data/henri_movies.json',import.meta.url),JSON.stringify(output,null,2));console.log(JSON.stringify({scope:output.scope,importable:movies.length,excluded:excluded.length,failures}));if(failures.length)throw new Error('HENRI collection has unresolved pages; export is not importable');
}
