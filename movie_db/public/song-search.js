// Lets a song be found in Russian or Latin letters: "Kolyma" finds «Журавли над Колымой».
const latin={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'iu',я:'ia'};
export function searchKey(text){
 return [...(text??'').normalize('NFC').toLowerCase()].map(c=>latin[c]??c).join('').normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/shch/g,'sh').replace(/kh/g,'h').replace(/ts/g,'c').replace(/[yj]/g,'i').replace(/i+/g,'i').replace(/['’`]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
// Classical albums also carry a composer, the work each movement belongs to, and names in another language.
// An album whose name, composer or performer matches is shown whole; otherwise only its matching songs are shown.
const keys=new Map(),keyOf=text=>{let key=keys.get(text);if(key===undefined)keys.set(text,key=searchKey(text));return key;};
// The first place in the song where all the words are sung close together: one line, or two in a row.
function heardLine(lines,words){
 const at=lines.findIndex(([,line],i)=>{const key=keyOf(line)+(i+1<lines.length?' '+keyOf(lines[i+1][1]):'');return words.every(w=>key.includes(w));});
 if(at<0)return null;
 const all=key=>words.every(w=>key.includes(w)),next=lines[at+1];
 return all(keyOf(lines[at][1]))?lines[at][1]:next&&all(keyOf(next[1]))?next[1]:lines[at][1]+' / '+next[1];
}
export function searchAlbums(albums,query,texts={}){
 const words=searchKey(query).split(' ').filter(Boolean)
  // Russian endings change with the sentence: «Колыма» should find «Колымой».
  .map(w=>w.length>4?w.replace(/[aeiou]+$/,''):w);if(!words.length)return albums;
 const has=text=>{const key=searchKey(text);return words.every(w=>key.includes(w));};
 return albums.flatMap(a=>{
  if(has(`${a.composer??''} ${a.performer} ${a.title} ${a.names??''}`))return [a];
  const tracks=a.tracks.flatMap(t=>{
   if(has([a.composer,a.performer,a.title,a.names,a.note,t.composer,t.work,t.title,t.detail,t.with,t.words,t.music,t.year].join(' ')))return [t];
   const heard=heardLine(texts[a.id+'/'+t.number]??[],words);return heard?[{...t,heard}]:[];
  });
  return tracks.length?[{...a,tracks}]:[];
 });
}

// Classical music is searched by whole works. The movements of one work are one piece; it starts at its first movement.
export const starts=album=>album.tracks.filter((t,i)=>!t.work||t.work!==album.tracks[i-1]?.work||t.composer!==album.tracks[i-1].composer);
// Names that the Russian letters alone do not lead to, and other common spellings.
const otherNames={'Johann Sebastian Bach':'Бах','Ludwig van Beethoven':'Бетховен','Johannes Brahms':'Брамс','Béla Bartók':'Барток','Benjamin Britten':'Бриттен','Max Bruch':'Брух','Frédéric Chopin':'Шопен','Claude Debussy':'Дебюсси','Antonín Dvořák':'Дворжак','Edward Elgar':'Элгар','Gabriel Fauré':'Форе','César Franck':'Франк','George Gershwin':'Гершвин','Alexander Glazunov':'Глазунов','Edvard Grieg':'Григ','George Frideric Handel':'Гендель','Joseph Haydn':'Гайдн','Paul Hindemith':'Хиндемит','Aram Khachaturian':'Хачатурян','Fritz Kreisler':'Крейслер','Édouard Lalo':'Лало','Franz Liszt':'Лист','Felix Mendelssohn':'Мендельсон','Wolfgang Amadeus Mozart':'Моцарт','Modest Mussorgsky':'Мусоргский','Niccolò Paganini':'Паганини','Sergei Prokofiev':'Прокофьев','Sergei Rachmaninoff':'Рахманинов Rachmaninov','Maurice Ravel':'Равель','Nikolai Rimsky-Korsakov':'Римский-Корсаков','Camille Saint-Saëns':'Сен-Санс','Pablo de Sarasate':'Сарасате','Franz Schubert':'Шуберт','Robert Schumann':'Шуман','Alexander Scriabin':'Скрябин','Dmitri Shostakovich':'Шостакович','Jean Sibelius':'Сибелиус','Richard Strauss':'Штраус','Igor Stravinsky':'Стравинский','Karol Szymanowski':'Шимановский','Pyotr Tchaikovsky':'Чайковский','Henri Vieuxtemps':'Вьетан','Antonio Vivaldi':'Вивальди','Richard Wagner':'Вагнер','Carl Maria von Weber':'Вебер','Anton Webern':'Веберн','Henryk Wieniawski':'Венявский','Hugo Wolf':'Вольф','Muzio Clementi':'Клементи','Carl Czerny':'Черни','Domenico Scarlatti':'Скарлатти','John Philip Sousa':'Суза Соуза','Moritz Moszkowski':'Мошковский','Ernő Dohnányi':'Донаньи','Francis Poulenc':'Пуленк',
 'Vladimir Horowitz':'Горовиц Horovitz','Jascha Heifetz':'Хейфец','Sviatoslav Richter':'Рихтер','Arthur Rubinstein':'Рубинштейн','Dietrich Fischer-Dieskau':'Фишер-Дискау','Gregor Piatigorsky':'Пятигорский','Nathan Milstein':'Мильштейн','Arturo Toscanini':'Тосканини','Fritz Reiner':'Райнер','Colin Davis':'Дэвис Девис','Artur Schnabel':'Шнабель','Staatskapelle Dresden':'Дрезденская капелла','Karl Ulrich Schnabel':'Шнабель','Therese Behr-Schnabel':'Бер-Шнабель Шнабель','Pierre Fournier':'Фурнье','Malcolm Sargent':'Сарджент','George Szell':'Селл','Walter Susskind':'Зюскинд Süsskind','Issay Dobrowen':'Добровейн','Alceo Galliera':'Галлиера Гальера','Leningrad Philharmonic Orchestra':'Ленинградская филармония Ленинградский филармонический','Alban Berg Quartet':'Квартет имени Альбана Берга','Peter Schreier':'Шрайер','András Schiff':'Шифф','Heinrich Schiff':'Шифф','Georg Hörtnagel':'Хёртнагель Хертнагель'};
// The name under which data/classical-notes.json keeps what is known about a piece.
export const noteKey=(album,track)=>(track.composer||album.composer||'')+' | '+(track.work||track.title);
// Two recordings are of one piece when composer and title agree, whatever nickname, year or Russian name stands beside it.
// What an English remark in brackets says is kept: the waltz of one ballet is not the waltz of another.
const plainTitle=text=>searchKey((text??'').replace(/\((?:c\. ?)?[^()A-Za-z]*\)/g,' ').replace(/[“"«][^”"»]*[”"»]/g,' ').replace(/,? for [^,]*(?=,|$)/g,' '));
export const samePiece=(composer,title)=>(composer??'')+' | '+(plainTitle(title)||title);
export function otherRecordings(works,{composer,album,track}){
 const wanted=plainTitle(track.work||track.title);if(!wanted||!composer)return [];
 return works.filter(w=>w.album.id!==album.id&&w.composer===composer&&plainTitle(w.track.work||w.track.title)===wanted);
}
export function classicalWorks(albums){
 return albums.flatMap(album=>starts(album).map(track=>{
  const composer=track.composer||album.composer||'',artists=track.artists??[album.performer],form=track.form||'Other recordings';
  const movements=track.work?album.tracks.filter(t=>t.work===track.work&&t.composer===track.composer).map(t=>t.title):[track.title];
  return {album,track,composer,artists,form,key:' '+searchKey([composer,track.work,...movements,...artists,form,album.names,...[composer,...artists].map(n=>otherNames[n])].join(' '))+' '};
 }));
}
// Every word has to begin a word of the piece, and a number has to be the whole number: "sonata 1" is not No. 10.
// Only a word found nowhere as it is written is tried without its ending: "Рахманинова", but not "appassionato" for "Appassionata".
const spelled=(query,works)=>searchKey(query.replace(/(\p{L})(?=\d)/gu,'$1 ')).split(' ').filter(Boolean).map(w=>/^\d+$/.test(w)?' '+w+' ':w.length>4&&!works.some(x=>x.key.includes(' '+w))?' '+w.replace(/[aeiou]+$/,''):' '+w);
// Whether the words ask for this composer or player, in English or in Russian.
export function namesPerson(name,query){const key=' '+searchKey(name+' '+(otherNames[name]??''))+' ',words=spelled(query,[{key}]);return words.length>0&&words.every(w=>key.includes(w));}
export function filterWorks(works,{query='',composer='',artist='',genre=''}){
 const words=spelled(query,works);
 return works.filter(w=>(!composer||w.composer===composer)&&(!artist||w.artists.includes(artist))&&(!genre||w.form===genre)&&words.every(word=>w.key.includes(word)));
}
// What each filter can still offer beside the words and the other filters, with the number of pieces.
export function filterChoices(works,wanted){
 const count=(kind,of)=>{const found=new Map();for(const w of filterWorks(works,{...wanted,[kind]:''}))for(const name of of(w))if(name)found.set(name,(found.get(name)??0)+1);return found;};
 return {composer:count('composer',w=>[w.composer]),artist:count('artist',w=>w.artists),genre:count('genre',w=>[w.form])};
}
