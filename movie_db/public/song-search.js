// Lets a song be found in Russian or Latin letters: "Kolyma" finds «Журавли над Колымой».
const latin={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'iu',я:'ia'};
export function searchKey(text){
 return [...(text??'').normalize('NFC').toLowerCase()].map(c=>latin[c]??c).join('').normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/shch/g,'sh').replace(/kh/g,'h').replace(/ts/g,'c').replace(/[yj]/g,'i').replace(/i+/g,'i').replace(/['’`]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
// An album whose name or performer matches is shown whole; otherwise only its matching songs are shown.
export function searchAlbums(albums,query){
 const words=searchKey(query).split(' ').filter(Boolean)
  // Russian endings change with the sentence: «Колыма» should find «Колымой».
  .map(w=>w.length>4?w.replace(/[aeiou]+$/,''):w);if(!words.length)return albums;
 const has=text=>{const key=searchKey(text);return words.every(w=>key.includes(w));};
 return albums.flatMap(a=>{
  if(has(`${a.performer} ${a.title}`))return [a];
  const tracks=a.tracks.filter(t=>has([a.performer,a.title,t.title,t.detail,t.with,t.words,t.music,t.year].join(' ')));
  return tracks.length?[{...a,tracks}]:[];
 });
}
