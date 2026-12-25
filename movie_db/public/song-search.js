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
