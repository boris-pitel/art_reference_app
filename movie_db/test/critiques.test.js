import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {criticLinks,imdbId} from '../public/critic-links.js';
import {critiquePayload,isPrivateAddress,publicUrl,checkArticle,createCritiqueFinder,openCritiqueCache} from '../core/critiques.js';

const movie={id:7,title:'Stalker',year:1979,director:'Andrei Tarkovsky',country:'Soviet Union',content_type:'film'};
const publicHost=async()=>[{address:'93.184.216.34'}];
const page=(body,{status=200,headers={}}={})=>new Response(body,{status,headers:{'content-type':'text/html; charset=utf-8',...headers}});

test('critic links cover English and Russian sources and use a stored IMDb ID when there is one',()=>{
 const links=criticLinks({...movie,extendedPlots:[{imdb_id:'tt0079944'}]});
 assert.deepEqual([...new Set(links.map(l=>l.group))],['English','Russian']);
 assert.equal(links[0].url,'https://www.imdb.com/title/tt0079944/externalreviews/');
 assert.ok(links.every(l=>l.url.startsWith('https://')));
 assert.ok(links.some(l=>l.url.includes('kinopoisk.ru')));
 assert.ok(decodeURIComponent(links.find(l=>l.label==='All reviews').url).includes('"Stalker" 1979'));
 assert.equal(imdbId({extendedPlots:[{imdb_id:'javascript:alert(1)'}]}),null);
 assert.match(criticLinks(movie)[0].url,/imdb\.com\/find\//);
 assert.deepEqual(criticLinks({title:'  '}),[]);
});

test('the request asks web search for English and Russian criticism and sends only film data',()=>{
 const payload=critiquePayload({...movie,description:'secret plot'});
 assert.deepEqual(payload.tools,[{type:'web_search'}]);
 assert.equal(payload.store,false);
 assert.deepEqual(JSON.parse(payload.input),{title:'Stalker',year:1979,director:'Andrei Tarkovsky',country:'Soviet Union',type:'film'});
 assert.deepEqual(payload.text.format.schema.properties.articles.items.properties.language.enum,['en','ru']);
});

test('links to private networks, raw addresses, credentials and odd ports are never opened',async()=>{
 for(const address of ['127.0.0.1','10.1.2.3','192.168.1.62','172.20.0.1','169.254.1.1','100.64.0.1','::1','fd00::1','fe80::1','::ffff:192.168.1.1'])assert.equal(isPrivateAddress(address),true,address);
 assert.equal(isPrivateAddress('93.184.216.34'),false);
 for(const url of ['http://192.168.1.62/','https://localhost/x','https://user:pw@example.com/','https://example.com:8080/','file:///etc/passwd','https://nas.local/','https://intranet/'])assert.equal(await publicUrl(url,publicHost),null,url);
 assert.equal(await publicUrl('https://evil.example.com/',async()=>[{address:'192.168.1.62'}]),null);
 assert.equal((await publicUrl('https://example.com/review',publicHost)).href,'https://example.com/review');
});

test('a link is kept only when the page names the film, in either title',async()=>{
 const check=(body,article={})=>checkArticle({url:'https://example.com/a',titleInArticle:'Сталкер',...article},movie,{request:async()=>page(body),resolveHost:publicHost});
 assert.equal((await check('<h1>Stalker review</h1>')).status,'verified');
 assert.equal((await check('<p>Рецензия на «Сталкер» Тарковского</p>')).status,'verified');
 assert.equal((await check('<p>A review of Solaris</p>')).status,'mismatch');
 assert.equal((await check('<script>var t="Stalker"</script><p>Nothing</p>')).status,'mismatch');
});

test('gone links are dropped, sites that refuse robots stay unchecked, and redirects are rechecked',async()=>{
 const run=request=>checkArticle({url:'https://example.com/a',titleInArticle:''},movie,{request,resolveHost:async host=>host==='internal.example.com'?[{address:'10.0.0.5'}]:[{address:'93.184.216.34'}]});
 assert.equal((await run(async()=>page('',{status:404}))).status,'missing');
 assert.equal((await run(async()=>page('',{status:403}))).status,'unchecked');
 assert.equal((await run(async()=>{throw new Error('timeout');})).status,'unchecked');
 assert.equal((await run(async()=>page('',{status:302,headers:{location:'https://internal.example.com/'}}))).status,'missing');
 const visited=[];
 const moved=await run(async url=>{visited.push(url);return url.endsWith('/a')?page('',{status:301,headers:{location:'/b'}}):page('Stalker');});
 assert.deepEqual([moved.status,moved.url,visited],['verified','https://example.com/b',['https://example.com/a','https://example.com/b']]);
});

test('the finder keeps checked and unchecked articles, removes the rest and reports how many',async()=>{
 const articles=[
  {title:'Zone of mystery',publication:'Film Comment',author:'A. Critic',date:'2017-03-01',language:'en',url:'https://example.com/ok',titleInArticle:'Stalker',summary:'Praises it.'},
  {title:'Blocked',publication:'Paper',author:'',date:'1979',language:'en',url:'https://example.com/blocked',titleInArticle:'Stalker',summary:'Mixed.'},
  {title:'Gone',publication:'Old',author:'',date:'2001',language:'en',url:'https://example.com/gone',titleInArticle:'Stalker',summary:'x'},
  {title:'Другой фильм',publication:'Сеанс',author:'',date:'not a date',language:'ru',url:'https://example.com/other',titleInArticle:'Сталкер',summary:'x'},
  {title:'Duplicate',publication:'Film Comment',author:'',date:'',language:'en',url:'https://example.com/ok',titleInArticle:'Stalker',summary:'x'},
 ];
 const sent=[];
 const find=createCritiqueFinder({apiKey:'test',now:()=>new Date('2026-12-08T10:00:00Z'),resolveHost:publicHost,
  request:async(url,options)=>{sent.push(JSON.parse(options.body));return Response.json({status:'completed',output:[{type:'web_search_call'},{type:'message',content:[{type:'output_text',text:JSON.stringify({articles})}]}]});},
  pageRequest:async url=>url.endsWith('/ok')?page('Stalker'):url.endsWith('/blocked')?page('',{status:403}):url.endsWith('/gone')?page('',{status:404}):page('Solaris')});
 const result=await find(movie);
 assert.equal(sent.length,1);
 assert.deepEqual(result.articles.map(a=>[a.title,a.checked]),[['Zone of mystery',true],['Blocked',false]]);
 assert.equal(result.returned,4);assert.equal(result.dropped,2);assert.equal(result.searchedAt,'2026-12-08T10:00:00.000Z');
});

test('failures and incomplete answers become clear errors, and a second search waits for the first',async()=>{
 const failing=createCritiqueFinder({apiKey:'k',request:async()=>Response.json({error:{message:'no'}},{status:400})});
 const errors=[];const quiet=console.error;console.error=(...args)=>errors.push(args.join(' '));
 try{await assert.rejects(failing(movie),{statusCode:502});}finally{console.error=quiet;}
 const incomplete=createCritiqueFinder({apiKey:'k',request:async()=>Response.json({status:'incomplete',output:[]})});
 await assert.rejects(incomplete(movie),/incomplete/);
 let release;const slow=createCritiqueFinder({apiKey:'k',request:()=>new Promise(resolve=>{release=()=>resolve(Response.json({status:'completed',output:[{content:[{type:'output_text',text:'{"articles":[]}'}]}]}));})});
 const first=slow(movie);await assert.rejects(slow(movie),{statusCode:429});release();assert.deepEqual((await first).articles,[]);
 assert.equal(createCritiqueFinder({apiKey:' '}),null);
});

test('results are cached per work and replaced by a new search',()=>{
 const cache=openCritiqueCache(new DatabaseSync(':memory:'));
 assert.equal(cache.get(7),null);
 cache.set(7,{searchedAt:'2026-12-01T00:00:00Z',articles:[{title:'a'}]});
 cache.set(7,{searchedAt:'2026-12-08T00:00:00Z',articles:[]});
 assert.deepEqual(cache.get(7),{searchedAt:'2026-12-08T00:00:00Z',articles:[]});
});
