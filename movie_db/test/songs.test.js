import {approveAs} from './support/approve.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {albumPath,parseRange,repairCyrillic,safeName} from '../core/songs.js';
import {formOf} from '../core/classical-forms.js';
import {splitTitle} from '../core/song-titles.js';
import {searchAlbums,classicalWorks,filterWorks,filterChoices,namesPerson,noteKey} from '../public/song-search.js';
import {artistsOf} from '../core/classical-artists.js';

test('garbled Russian tags are repaired and other text is left alone',()=>{
 assert.equal(repairCyrillic(Buffer.from([0xc6,0xf3,0xf0,0xe0,0xe2,0xeb,0xe8]).toString('latin1')),'Журавли');
 for(const text of ['Журавли','Café','Track 1','naïve','','Édith Piaf'])assert.equal(repairCyrillic(text),text);
});
test('file names work on Windows and cannot leave the song folder',()=>{
 assert.equal(safeName('Что? Где: "Когда".'),'Что Где Когда');assert.equal(safeName('  '),'Без названия');
 assert.equal(albumPath('/songs','Автор/Альбом','01.mp3'),'/songs/Автор/Альбом/01.mp3');
 for(const [folder,file] of [['../x','a.mp3'],['a','../a.mp3'],['a\\..','b.mp3'],['a//b','c.mp3']])assert.throws(()=>albumPath('/songs',folder,file));
});
test('ranges are read the way browsers send them',()=>{
 assert.deepEqual(parseRange('bytes=2-4',10),{start:2,end:4});assert.deepEqual(parseRange('bytes=7-',10),{start:7,end:9});assert.deepEqual(parseRange('bytes=-3',10),{start:7,end:9});
 assert.deepEqual(parseRange('bytes=5-99',10),{start:5,end:9});assert.equal(parseRange('bytes=10-',10),'invalid');assert.equal(parseRange(undefined,10),null);
});
test('songs are found in Russian and Latin letters',()=>{
 const albums=[{performer:'Кира Смирнова',title:'Корабли',tracks:[{title:'Журавли над Колымой'},{title:'Чуйский тракт',with:'Григорий Гладков'}]}];
 const titles=q=>searchAlbums(albums,q).flatMap(a=>a.tracks.map(t=>t.title));
 for(const q of ['колымой','Kolyma','zhuravli'])assert.deepEqual(titles(q),['Журавли над Колымой'],q);
 for(const q of ['Гладков','gladkov','chuisky','Chuysky trakt'])assert.deepEqual(titles(q),['Чуйский тракт'],q);
 assert.equal(titles('smirnova').length,2);assert.equal(titles('').length,2);assert.equal(titles('nothing').length,0);
});
test('classical music is found by composer, player, work, and in another language',()=>{
 const albums=[{id:'a',composer:'Ludwig van Beethoven',names:'Бетховен Ашкенази',performer:'Vladimir Ashkenazy',title:'Piano Sonatas Nos. 1–3',tracks:[{number:1,work:'Piano Sonata No. 1 in F minor',title:'I. Allegro'},{number:2,work:'Piano Sonata No. 2 in A',title:'I. Allegro vivace'}]}];
 const found=q=>searchAlbums(albums,q)[0]?.tracks.map(t=>t.number)??[];
 for(const q of ['Beethoven','Бетховен','ashkenazy'])assert.deepEqual(found(q),[1,2],q);
 // In a performer's collection each piece names its composer.
 const mixed=[{id:'h',performer:'Jascha Heifetz',names:'Хейфец',title:'Sample',tracks:[{number:1,composer:'Johannes Brahms',work:'Concerto',title:'I'},{number:2,composer:'Max Bruch',work:'Concerto',title:'I'}]}];
 assert.deepEqual(searchAlbums(mixed,'Brahms')[0].tracks.map(t=>t.number),[1]);assert.equal(searchAlbums(mixed,'Хейфец')[0].tracks.length,2);
 assert.deepEqual(found('F minor'),[1]);assert.deepEqual(found('vivace'),[2]);assert.deepEqual(found('Mozart'),[]);
});
test('a classical work is grouped by the form its title names, or the one written in album.json',()=>{
 const form=(work,own={},album={})=>formOf({work,title:'I. Allegro',...own},album);
 for(const [work,expected] of [['Symphony No. 5 in C minor, Op. 67','Symphonies'],['“Youth” Symphony in D minor','Symphonies'],['Piano Sonata No. 2 in A major','Piano sonatas'],['Violin Sonata in G minor','Violin sonatas and partitas'],
  ['Partita No. 1 in B minor, BWV 1002','Violin sonatas and partitas'],['Double Concerto in A minor','Concertos and solos with orchestra'],['Piano Trio in A minor','Chamber music'],['Twelve Songs, Op. 21','Songs'],
  ['Symphonic Dances, Op. 45','Orchestral works'],['Symphonic Dances for two pianos, Op. 45','Piano pieces'],['Six Choruses for women’s voices and piano','Choral works']])assert.equal(form(work),expected,work);
 // Where a piece comes from does not decide its form.
 assert.equal(form('Rondo (Piano Sonata in D major, D. 850)',{},{form:'Violin pieces'}),'Violin pieces');assert.equal(form('Song Without Words',{},{form:'Piano pieces'}),'Piano pieces');
 assert.equal(form('Concerto for Violin, Piano and String Quartet',{form:'Chamber music'}),'Chamber music');assert.equal(form('Night'),undefined);
});
test('the people and ensembles of a classical piece are named one by one',()=>{
 const artists=(performer,own)=>artistsOf({with:own},{performer});
 assert.deepEqual(artists('Jascha Heifetz','Primrose, viola; Piatigorsky, cello'),['Jascha Heifetz','William Primrose','Gregor Piatigorsky']);
 assert.deepEqual(artists('Sviatoslav Richter','Valery Barkov and Valentin Snegirev, percussion'),['Sviatoslav Richter','Valery Barkov','Valentin Snegirev']);
 // On a shared disc only the player of the piece.
 assert.deepEqual(artists('Vladimir Horowitz; Emil Gilels','Emil Gilels'),['Emil Gilels']);
 assert.deepEqual(artists('Dmitri Kitayenko; Leonard Slatkin','Danish National Radio Symphony Orchestra and Choir, Dmitri Kitayenko'),['Danish National Radio Symphony Orchestra','Danish National Radio Choir','Dmitri Kitayenko']);
});
test('classical works are searched whole, and filtered by composer, artist and genre',()=>{
 const sonata=(n,rest)=>['I. Allegro','II. Adagio'].map(title=>({work:'Piano Sonata No. '+n+' in C major, K. 28'+n,title,form:'Piano sonatas',...rest}));
 const works=classicalWorks([{id:'a',composer:'Ludwig van Beethoven',performer:'Vladimir Ashkenazy',title:'Mozart and others',tracks:[...sonata(1),...sonata(10)]},
  {id:'b',performer:'Sviatoslav Richter',title:'Recital',tracks:[...sonata(1,{composer:'Wolfgang Amadeus Mozart'}),{work:'',title:'Cello Sonata No. 3',composer:'Ludwig van Beethoven',form:'Cello sonatas',artists:['Sviatoslav Richter','Mstislav Rostropovich']}]}]);
 const found=wanted=>filterWorks(works,wanted).map(w=>w.album.id+(w.track.work||w.track.title).match(/No\. \d+/)[0].slice(3));
 assert.equal(works.length,4);assert.deepEqual(found({query:'sonata 1'}),['a 1','b 1']);assert.deepEqual(found({query:'K281'}),['a 1','b 1']);
 assert.deepEqual(found({query:'Моцарт'}),['b 1']);assert.deepEqual(found({query:'mozart adagio'}),['b 1']);assert.deepEqual(found({query:'Бетховен Ростропович'}),['b 3']);
 assert.deepEqual(found({composer:'Ludwig van Beethoven'}),['a 1','a 10','b 3']);assert.deepEqual(found({composer:'Ludwig van Beethoven',artist:'Sviatoslav Richter'}),['b 3']);assert.deepEqual(found({genre:'Piano sonatas',query:'richter'}),['b 1']);
 // A word is shortened only when it is found nowhere as written.
 const ending=classicalWorks([{id:'c',performer:'X',title:'',tracks:[{title:'Sonata “Appassionata”',composer:'Sergei Rachmaninoff'},{title:'Allegro appassionato',composer:'Franz Liszt'}]}]);
 assert.equal(filterWorks(ending,{query:'Appassionata'}).length,1);assert.equal(filterWorks(ending,{query:'Рахманинова'}).length,1);
 assert.ok(namesPerson('Ludwig van Beethoven','Бетховен'));for(const [name,russian] of [['Arturo Toscanini','Тосканини'],['Domenico Scarlatti','Скарлатти'],['Maria Yudina','Юдина'],['Colin Davis','Дэвис'],['Artur Schnabel','Шнабель'],['Karl Ulrich Schnabel','Шнабель'],['Pierre Fournier','Фурнье'],['Yevgeny Mravinsky','Мравинский'],['Leningrad Philharmonic Orchestra','Ленинградская филармония'],['Alban Berg Quartet','Квартет имени Берга'],['Peter Schreier','Шрайер'],['András Schiff','Шифф']])assert.ok(namesPerson(name,russian),name);assert.ok(!namesPerson('Ludwig van Beethoven','sonata'));assert.ok(!namesPerson('Ludwig van Beethoven',''));
 // A filter offers what the other filters leave, and all of its own choices.
 const choices=filterChoices(works,{query:'',composer:'Ludwig van Beethoven',artist:'',genre:''});
 assert.deepEqual([...choices.composer],[['Ludwig van Beethoven',3],['Wolfgang Amadeus Mozart',1]]);assert.deepEqual([...choices.artist],[['Vladimir Ashkenazy',2],['Sviatoslav Richter',1],['Mstislav Rostropovich',1]]);
});
test('a note belongs to the whole work, under its own composer',()=>{
 assert.equal(noteKey({composer:'A'},{work:'Sonata',title:'I. Allegro'}),'A | Sonata');assert.equal(noteKey({performer:'P'},{composer:'B',title:'Waltz'}),'B | Waltz');
});
test('only the owner sees and hears the songs, family & friends also the classical music, and a song can be played from the middle',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-songs-')),path=join(folder,'movies.sqlite');openDatabase(path).close();
 approveAs(path,'admin','admin@example.com');approveAs(path,'family','family@example.com');approveAs(path,'general','general@example.com');
 const files=join(folder,'songs');mkdirSync(join(files,'Автор','Альбом'),{recursive:true});writeFileSync(join(files,'Автор','Альбом','01 – Песня.mp3'),'0123456789');writeFileSync(join(files,'Автор','Альбом','03 – Концерт.mp4'),'picture');
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,cookie,headers={},method='GET',body)=>fetch(base+route,{method,redirect:'manual',headers:{'x-forwarded-for':'203.0.113.5',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:base}:{}),...headers},body});
 const signIn=async email=>(await call('/api/auth/confirm',null,{},'POST',JSON.stringify({accessToken:email}))).headers.get('set-cookie').split(';')[0];
 try{
  const owner=await signIn('owner@example.com');
  assert.deepEqual(await(await call('/api/songs',owner)).json(),{albums:[]});
  writeFileSync(join(folder,'songs-config.json'),JSON.stringify({root:files}));
  writeFileSync(join(folder,'songs.json'),JSON.stringify({albums:[{id:'0123456789ab',folder:'Автор/Альбом',performer:'Автор',title:'Альбом',cover:null,tracks:[{number:1,title:'Песня',seconds:5,file:'01 – Песня.mp3'},{number:2,title:'Нет',seconds:5,file:'02.mp3'},{number:3,title:'Концерт',seconds:5,file:'03 – Концерт.mp4'}]}]}));
  const listed=await(await call('/api/songs',owner)).json(),url=listed.albums[0].tracks[0].url;
  assert.equal(JSON.stringify(listed).includes('.mp3'),false);assert.equal('folder' in listed.albums[0],false);
  // A filmed concert is marked, so that the page shows its picture.
  assert.deepEqual(listed.albums[0].tracks.map(t=>t.video),[undefined,undefined,true]);assert.equal(JSON.stringify(listed).includes('.mp4'),false);
  const film=await call(listed.albums[0].tracks[2].url,owner,{Range:'bytes=0-2'});assert.equal(film.status,206);assert.equal(film.headers.get('content-type'),'video/mp4');assert.equal(await film.text(),'pic');
  const whole=await call(url,owner);assert.equal(whole.status,200);assert.equal(whole.headers.get('content-type'),'audio/mpeg');assert.equal(await whole.text(),'0123456789');
  const part=await call(url,owner,{Range:'bytes=3-5'});assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),'bytes 3-5/10');assert.equal(await part.text(),'345');
  assert.equal((await call(url,owner,{Range:'bytes=50-'})).status,416);assert.equal((await call(url,owner,{},'HEAD')).headers.get('content-length'),'10');
  assert.equal((await call('/api/songs/0123456789ab/2',owner)).status,503);assert.equal((await call('/api/songs/0123456789ab/9',owner)).status,404);assert.equal((await call('/api/songs/0123456789ab/cover',owner)).status,404);
  assert.deepEqual(await(await call('/api/songs/texts',owner)).json(),{texts:{},corrected:{}});writeFileSync(join(folder,'song-texts.json'),JSON.stringify({texts:{'0123456789ab/1':[[0,'Строка']]}}));
  assert.equal((await(await call('/api/songs/texts',owner)).json()).texts['0123456789ab/1'][0][1],'Строка');
  // Corrections replace the computer's text, survive its later work, and can be dropped again.
  const text='/api/songs/0123456789ab/1/text',put=(lines,cookie=owner,route=text,headers={})=>call(route,cookie,headers,'PUT',JSON.stringify({lines})),read=async()=>(await call('/api/songs/texts',owner)).json();
  assert.deepEqual(await(await put([[0,' Верная  строка '],[4.6,'Вторая'],[6,'  ']])).json(),{lines:[[0,'Верная строка'],[5,'Вторая']],corrected:true,heard:true});
  writeFileSync(join(folder,'song-texts.json'),JSON.stringify({texts:{'0123456789ab/1':[[0,'Строка заново']],'0123456789ab/2':[[0,'Другая']]}}));
  assert.deepEqual(await read(),{texts:{'0123456789ab/1':[[0,'Верная строка'],[5,'Вторая']],'0123456789ab/2':[[0,'Другая']]},corrected:{'0123456789ab/1':{heard:true}}});
  for(const bad of ['x',[['a','b']],[[-1,'b']],[[0,5]],[[0,'я'.repeat(501)]]])assert.equal((await put(bad)).status,400);
  assert.equal((await put([[0,'a']],owner,'/api/songs/0123456789ab/9/text')).status,404);assert.equal((await put([[0,'a']],owner,text,{Origin:'https://elsewhere.example'})).status,403);
  await Promise.all([put([[0,'Один']]),put([[0,'Два']],owner,'/api/songs/0123456789ab/2/text')]);assert.deepEqual(Object.keys((await read()).corrected).sort(),['0123456789ab/1','0123456789ab/2']);
  assert.deepEqual(await(await call(text,owner,{},'DELETE','{}')).json(),{lines:[[0,'Строка заново']],corrected:false,heard:true});assert.equal((await read()).texts['0123456789ab/2'][0][1],'Два');
  assert.equal(readFileSync(join(folder,'song-corrections-history.jsonl'),'utf8').trim().split('\n').length,4);
  assert.match(await(await call('/songs',owner)).text(),/id="tab-songs"[^>]*aria-current/);assert.match(await(await call('/',owner)).text(),/id="tab-songs"/);
  // Classical music is a library of its own, with the same player. Family & friends and administrators can listen to it.
  assert.match(await(await call('/classical',owner)).text(),/id="tab-songs"[^>]*>Songs<\/a>\s*<a id="tab-classical"[^>]*aria-current="page">Classical music</);
  assert.deepEqual(await(await call('/api/classical',owner)).json(),{albums:[]});
  // The notes about the pieces are a file of their own, and the section works without it.
  assert.deepEqual(await(await call('/api/classical/notes',owner)).json(),{articles:{},pieces:{}});writeFileSync(join(folder,'classical-notes.json'),JSON.stringify({articles:{A:{text:'t',url:'u'}},pieces:{}}));assert.equal((await(await call('/api/classical/notes',owner)).json()).articles.A.text,'t');
  // So are the poems that are sung.
  assert.deepEqual(await(await call('/api/classical/poems',owner)).json(),{poems:{},songs:{}});writeFileSync(join(folder,'classical-poems.json'),JSON.stringify({poems:{p:{poet:'P',lines:[['de','en',1]]}},songs:{'ba9876543210/1':{poem:'p',at:[[1.5,0]]}}}));assert.equal((await(await call('/api/classical/poems',owner)).json()).songs['ba9876543210/1'].at[0][0],1.5);
  writeFileSync(join(folder,'classical-config.json'),JSON.stringify({root:files}));writeFileSync(join(folder,'classical.json'),JSON.stringify({albums:[{id:'ba9876543210',folder:'Автор/Альбом',performer:'Автор',title:'Соната',cover:null,tracks:[{number:1,title:'Allegro',seconds:5,file:'01 – Песня.mp3'}]}]}));
  const piece=(await(await call('/api/classical',owner)).json()).albums[0].tracks[0].url;assert.equal(piece,'/api/classical/ba9876543210/1');assert.equal(await(await call(piece,owner,{Range:'bytes=3-5'})).text(),'345');
  assert.equal((await call('/api/songs/ba9876543210/1',owner)).status,404);assert.equal((await call('/api/classical',owner,{},'PUT','{}')).status,405);
  for(const email of ['admin@example.com','family@example.com','general@example.com']){
   const cookie=await signIn(email),listens=email!=='general@example.com',home=await(await call('/',cookie)).text();
   assert.doesNotMatch(home,/tab-songs/,email);assert.equal(/tab-classical/.test(home),listens,email);
   for(const route of ['/songs','/api/songs','/api/songs/texts',url])assert.equal((await call(route,cookie)).status,404,email+' '+route);
   for(const route of ['/classical','/api/classical','/api/classical/notes','/api/classical/poems',piece,'/songs.js','/song-search.js','/songs.css'])assert.equal((await call(route,cookie)).status,listens?200:404,email+' '+route);
   if(listens){assert.doesNotMatch(await(await call('/classical',cookie)).text(),/tab-songs/);assert.equal((await call('/api/classical',cookie,{},'PUT','{}')).status,405);}
   assert.equal((await put([[0,'a']],cookie)).status,404);
  }
  for(const route of ['/api/songs','/api/songs/texts',url,'/api/classical','/api/classical/notes','/api/classical/poems',piece])assert.equal((await call(route)).status,401);
 }finally{await new Promise(resolve=>app.close(resolve));rmSync(folder,{recursive:true,force:true});}
});
test('titles that carry the first line, authors and year are taken apart',()=>{
 const split=text=>splitTitle(text,{performer:'Юрий Визбор'});
 assert.deepEqual(split("Мурманск ('Есть город матросов...') муз. С.Никитина, ст. П.Шубина 1979"),{title:'Мурманск',detail:'«Есть город матросов…»',year:'1979',words:'П. Шубин',music:'Сергей Никитин'});
 assert.deepEqual(split("Три минуты тишины ('По судну 'Кострома' стучит вода...') 1965"),{title:'Три минуты тишины',detail:'«По судну «Кострома» стучит вода…»',year:'1965',words:'',music:''});
 assert.deepEqual(split("Александра ('Не сразу все устроилось...') муз. С.Никитина, ст. совм. с Д.Сухаревым 1979").words,'Юрий Визбор, Дмитрий Сухарев');
 const both=split('Живет на свете девочка - муз. и ст. А.Якушевой 1962');assert.equal(both.title,'Живет на свете девочка');assert.equal(both.words,'Ада Якушева');assert.equal(both.music,'Ада Якушева');
 assert.equal(split('На далекой Амазонке - муз. В.Берковского, М.Синельникова, ст. Р.Киплинга в пер. С.Маршака 1968').words,'Редьярд Киплинг (перевод: Самуил Маршак)');
 assert.equal(split("Республика Тува ('Вот и все. Заправлены моторы...')1968").year,'1968');assert.equal(split('Кандалакша-56').title,'Кандалакша-56');
 assert.deepEqual(split("Трудно здесь... ('Целинный' вариант песни 'Мама, я хочу домой')").title,'Трудно здесь... («Целинный» вариант песни «Мама, я хочу домой»)');
 assert.deepEqual(split("Полярное кольцо - с песнями 'Песенка о ЗФИ' и 'Полярное кольцо' ('Кругозор', 1968, № 12)"),{title:'Полярное кольцо',detail:'с песнями «Песенка о ЗФИ» и «Полярное кольцо» («Кругозор», 1968, № 12)',year:'1968',words:'',music:''});
 assert.equal(split('Журавли над Колымой').title,'Журавли над Колымой');assert.equal(split('').title,'');
});
test('songs are found by words sung in them, showing the line',()=>{
 const albums=[{id:'a',performer:'Автор',title:'Альбом',tracks:[{number:1,title:'Первая'},{number:2,title:'Вторая'}]}],texts={'a/2':[[0,'Над рекой стоит туман'],[5,'Лодка тихо отплывает'],[9,'Берег скрылся вдалеке']]};
 const find=q=>searchAlbums(albums,q,texts).flatMap(a=>a.tracks.map(t=>[t.title,t.heard]));
 assert.deepEqual(find('лодка отплывает'),[['Вторая','Лодка тихо отплывает']]);assert.deepEqual(find('lodka tiho'),[['Вторая','Лодка тихо отплывает']]);
 assert.deepEqual(find('отплывает берег'),[['Вторая','Лодка тихо отплывает / Берег скрылся вдалеке']]);assert.deepEqual(find('берег скрылся'),[['Вторая','Берег скрылся вдалеке']]);
 assert.deepEqual(find('туман вдалеке'),[]);assert.deepEqual(find('первая'),[['Первая',undefined]]);
});
test('a name given only in the album note finds the album',()=>{
 const albums=[{id:'a',performer:'Дина Верни',title:'Альбом',note:'Dina Vierny',tracks:[{number:1,title:'Одесса'}]}];
 assert.equal(searchAlbums(albums,'vierny').length,1);assert.equal(searchAlbums(albums,'verni').length,1);assert.equal(searchAlbums(albums,'piaf').length,0);
});
