// The musical form of a classical work, under which the pages group it. The names and their order are in public/songs.js.
// Only what a title says for certain is decided here. The rest comes from album.json: "form" of a track,
// or "form" of the album for everything on the disc whose title does not tell.
const concertos='Concertos and solos with orchestra';
const rules=[
 ['Songs',/\bSongs, Op\./],
 ['Choral works',/\b(?:liturgy|vespers|cantata|oratorio|requiem|mass|stabat mater|te deum|magnificat|choruses)\b/i],
 ['Piano pieces',/\bfor (?:two pianos|piano)\b/],
 [concertos,/\bConcertos?\b|\bSinfonia concertante\b/],
 ['Symphonies',/^(?:“[^”]+” )?Symphony\b/],
 ['Orchestral works',/\bsymphonic poem\b|\bsymphonic dances\b|\boverture\b|\bfor orchestra\b/i],
 ['Violin sonatas and partitas',/\bViolin Sonat(?:a|ina)\b|^(?:Sonata|Partita) .*\bBWV 100[1-6]\b/],
 ['Cello sonatas',/\bCello Sonat(?:a|ina)\b/],
 ['Piano sonatas',/\bPiano Sonat(?:a|ina)\b/],
 ['Chamber music',/\b(?:Duo|Trio|Quartet|Quintet|Sextet|Septet|Octet|Nonet)\b/]
];
export function formOf(track,album){
 if(track.form)return track.form;
 // What stands in brackets is where a piece comes from: "Rondo (Piano Sonata in D major)" is not a sonata.
 const name=(track.work||track.title).replace(/\([^)]*\)/g,' ').replace(/\s+/g,' ').trim();
 return rules.find(([,title])=>title.test(name))?.[0]??album.form;
}
