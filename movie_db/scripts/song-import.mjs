// Puts a downloaded album into the song library, in three steps:
//   node scripts/song-import.mjs scan  "<album folder>"   reads the files and writes a draft album.json beside them
//   node scripts/song-import.mjs file  "<album folder>"   copies them, with clean names and tags, into the library
//   node scripts/song-import.mjs index                    rebuilds data/songs.json from every filed album
// A folder of discs works too: each disc inside it is scanned or filed as its own album.
// With --classical at the end it fills the Classical music library instead: there album.json also needs the composer,
// and each movement can name its work. A collection of many composers leaves the album's composer empty and names one for each piece.
// The pages group classical works by form (symphonies, piano sonatas...). Where a title does not tell it, album.json gives "form"
// for the piece, or for the whole disc; the index step names the works that still have none.
// The files in the album folder are never changed or deleted. Check album.json between the first two steps.
import {execFile} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {basename,dirname,extname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {albumId,isVideo,mediaType,repairCyrillic,safeName} from '../core/songs.js';
import {splitTitle} from '../core/song-titles.js';
import {formOf} from '../core/classical-forms.js';
import {artistsOf,composerName} from '../core/classical-artists.js';

const run=promisify(execFile),app=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const classical=process.argv.includes('--classical');
const library=classical?process.env.FRAME_CLASSICAL_LIBRARY||'M:\\classical':process.env.FRAME_SONGS_LIBRARY||'M:\\bards';
const index=classical?process.env.FRAME_CLASSICAL_INDEX||resolve(app,'data/classical.json'):process.env.FRAME_SONGS_INDEX||resolve(app,'data/songs.json');
const bundled=resolve(app,'data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin');
const tool=name=>existsSync(join(bundled,name+'.exe'))?join(bundled,name+'.exe'):name;
// A few at a time, so a large box set does not start hundreds of programs at once.
async function each(items,work){const results=[];let next=0;await Promise.all(Array.from({length:6},async()=>{while(next<items.length){const i=next++;results[i]=await work(items[i],i);}}));return results;}
const isAudio=name=>!!mediaType(name);
const read=path=>JSON.parse(readFileSync(path,'utf8'));
function save(path,value){writeFileSync(path+'.new',JSON.stringify(value,null,1)+'\n');renameSync(path+'.new',path);}
// The sound itself, ignoring tags, so the same recording is recognised under any name.
async function soundHash(path){return (await run(tool('ffmpeg'),['-v','error','-i',path,'-map','0:a:0','-c','copy','-f','md5','-'])).stdout.trim().replace(/^MD5=/,'');}
async function probe(path){
 const {format,streams}=JSON.parse((await run(tool('ffprobe'),['-v','error','-show_format','-show_streams','-of','json',path])).stdout);
 const tags=Object.fromEntries(Object.entries({...streams.find(s=>s.codec_type==='audio')?.tags,...format.tags}).map(([k,v])=>[k.toLowerCase(),repairCyrillic(v).trim()]));
 return {tags,picture:streams.find(s=>s.codec_type==='video')?.codec_name,seconds:Math.round(Number(format.duration)),kbps:Math.round(Number(format.bit_rate)/1000)};
}
function filedAlbums(folder='',found=[]){
 for(const entry of readdirSync(join(library,folder),{withFileTypes:true})){
  if(!entry.isDirectory()||entry.name.startsWith('_'))continue;
  const next=folder?folder+'/'+entry.name:entry.name;
  if(existsSync(join(library,next,'album.json')))found.push({folder:next,...read(join(library,next,'album.json'))});else filedAlbums(next,found);
 }
 return found;
}
const most=values=>{const count=new Map();for(const v of values.filter(Boolean))count.set(v,(count.get(v)??0)+1);return [...count].sort((a,b)=>b[1]-a[1])[0]?.[0]??'';};

// "Track 1" is a placeholder, not a title.
const realTitle=text=>/^(track|дорожка|трек|audiotrack)?[\s_.-]*\d*$/i.test(text??'')?'':text;
async function scan(source){
 const target=join(source,'album.json');if(existsSync(target))throw Error('album.json is already there. Correct it, or remove it to scan again.');
 const names=readdirSync(source).filter(isAudio).sort(new Intl.Collator('ru',{numeric:true}).compare);if(!names.length)throw Error('No songs in this folder.');
 const known=new Map(filedAlbums().flatMap(a=>a.tracks.map(t=>[t.sound,`${a.performer} – ${a.title}, ${t.number}`])));
 const songs=await each(names,async name=>({name,...await probe(join(source,name)),sound:await soundHash(join(source,name))}));
 const mixed=classical&&new Set(songs.map(s=>s.tags.composer??'')).size>1;
 const covers=readdirSync(source).filter(n=>/\.(jpe?g|png)$/i.test(n)),pictured=songs.find(s=>s.picture==='mjpeg');
 // Without a separate cover file, the picture inside the first song is used.
 const cover=covers.find(n=>/front|cover|folder/i.test(n))??covers[0]??(pictured?'embedded: '+pictured.name:null);
 const performer=most(songs.map(s=>s.tags.album_artist||s.tags.artist)),disc=/^(\d+)(?:\/(\d+))?$/.exec(most(songs.map(s=>s.tags.disc)));
 const [,title,from,to]=/^(.*?)(?:\s*\((\d{4})[-–](\d{4})\))?$/.exec(most(songs.map(s=>s.tags.album)));
 save(target,{...(classical?{composer:mixed?'':most(songs.map(s=>s.tags.composer)),names:''}:{}),performer,title,years:from?from+'–'+to:'',collection:'',disc:disc&&Number(disc[2])>1?Number(disc[1]):null,year:Number(/\d{4}/.exec(most(songs.map(s=>s.tags.date)))?.[0])||null,publisher:'',note:'',cover,
  tracks:songs.map((s,i)=>({number:i+1,...(classical?{...(mixed?{composer:s.tags.composer??''}:{}),work:'',title:realTitle(s.tags.title)}:splitTitle(realTitle(s.tags.title),{performer})),with:'',source:s.name,seconds:s.seconds,kbps:s.kbps,sound:s.sound}))});
 for(const [i,s] of songs.entries())console.log(String(i+1).padStart(2),s.name,`${Math.floor(s.seconds/60)}:${String(s.seconds%60).padStart(2,'0')}`,s.kbps+' kbps',realTitle(s.tags.title)||'(no title)',known.has(s.sound)?'ALREADY IN THE LIBRARY: '+known.get(s.sound):'');
 console.log('\nDraft written to',target,'- check the performer, album, year and titles before filing it.');
}

async function file(source){
 const album=read(join(source,'album.json'));
 if(!album.performer?.trim()||!album.title?.trim())throw Error('album.json needs a performer and an album title.');
 if(classical&&!album.composer?.trim()&&album.tracks.some(t=>!t.composer?.trim()))throw Error('album.json needs a composer, for the album or for each piece.');
 const untitled=album.tracks.filter(t=>!t.title?.trim());if(untitled.length)throw Error('These songs still need a title: '+untitled.map(t=>t.number).join(', '));
 if(new Set(album.tracks.map(t=>t.number)).size!==album.tracks.length)throw Error('Two songs have the same number.');
 // The same works by another player stand beside each other, under their composer.
 // A box with a different performer on each disc ("boxed": true) stays together instead, straight under its composer.
 const folder=safeName(classical&&album.composer?album.composer:album.performer)+'/'+(classical&&album.composer&&!(album.boxed&&album.collection)?safeName(album.performer)+'/':'')+(album.collection?safeName(`${album.collection}${album.year?` (${album.year})`:''}`)+'/'+safeName((album.disc?`CD ${String(album.disc).padStart(2,'0')} – `:'')+album.title):safeName((album.year?album.year+' – ':'')+album.title)),target=join(library,folder);
 if(existsSync(target))throw Error('This album is already in the library: '+folder);
 // Built beside its final place, so a failure never leaves half an album in the library.
 const work=join(library,'_Incoming','.filing-'+albumId(folder));rmSync(work,{recursive:true,force:true});mkdirSync(work,{recursive:true});
 try{
  const tracks=await each(album.tracks,async ({source:name,...t})=>{
   const out=`${String(t.number).padStart(2,'0')} – ${safeName((t.work?t.work+' – '+t.title:t.title).slice(0,90))}${extname(name).toLowerCase()}`;
   const tags={title:t.work?t.work+': '+t.title:t.title,artist:album.performer==='Разные исполнители'&&t.with?t.with:album.performer+(t.with?', '+t.with:''),album_artist:album.performer,album:album.title,track:`${t.number}/${album.tracks.length}`,disc:album.disc??'',date:t.year?.match(/\d{4}/)?.[0]??album.year??'',composer:classical?t.composer||album.composer:[t.words,t.music].filter(Boolean).join(', ')};
   await run(tool('ffmpeg'),['-v','error','-i',join(source,name),'-map','0:a:0',...(isVideo(name)?['-map','0:v:0']:[]),'-c','copy','-map_metadata','-1',...(extname(name).toLowerCase()==='.mp3'?['-id3v2_version','3']:/^\.m(4a|p4)$/i.test(extname(name))?['-movflags','+faststart']:[]),...Object.entries(tags).filter(([,v])=>v!=='').flatMap(([k,v])=>['-metadata',k+'='+v]),join(work,out)]);
   if(await soundHash(join(work,out))!==t.sound)throw Error('The copy of song '+t.number+' does not match the original.');
   return {...t,file:out,bytes:statSync(join(work,out)).size};
  });
  let cover=null;
  if(album.cover?.startsWith('embedded: ')){cover='cover.jpg';await run(tool('ffmpeg'),['-v','error','-i',join(source,album.cover.slice(10)),'-map','0:v:0','-c','copy','-frames:v','1','-update','1',join(work,cover)]);}
  else if(album.cover){cover='cover'+extname(album.cover).toLowerCase();copyFileSync(join(source,album.cover),join(work,cover));}
  save(join(work,'album.json'),{...album,cover,tracks});
  mkdirSync(dirname(target),{recursive:true});renameSync(work,target);
 }catch(error){rmSync(work,{recursive:true,force:true});throw error;}
 console.log('Filed',album.tracks.length,'songs in',target);
}

function buildIndex(){
 const order=new Intl.Collator('ru').compare;
 // The discs of a boxed set follow each other whoever plays; the set stands among the performers by its own name.
 const shelf=a=>a.boxed&&a.collection?a.collection:a.performer;
 const albums=filedAlbums().map(({tracks,form,...a})=>({id:albumId(a.folder),...a,tracks:tracks.map(({sound,kbps,bytes,...t})=>classical?{...t,...(t.composer?{composer:composerName(t.composer)}:{}),form:formOf(t,{form}),artists:artistsOf(t,a)}:t)})).sort((a,b)=>order(a.composer??'',b.composer??'')||order(shelf(a),shelf(b))||order(a.collection??'',b.collection??'')||(a.disc??0)-(b.disc??0)||(a.year??9999)-(b.year??9999)||order(a.title,b.title));
 save(index,{albums});console.log('Listed',albums.length,'albums,',albums.reduce((n,a)=>n+a.tracks.length,0),'songs in',basename(index));
 const formless=classical?new Set(albums.flatMap(a=>a.tracks.filter(t=>!t.form).map(t=>a.folder+': '+(t.work||t.title)))):[];
 for(const work of formless)console.log('NO FORM, add "form" to album.json:',work);
}

// The folder itself, or each disc inside it.
async function albums(folder,work){
 if(readdirSync(folder).some(isAudio))return work(folder);
 const discs=readdirSync(folder,{withFileTypes:true}).filter(e=>e.isDirectory()&&readdirSync(join(folder,e.name)).some(isAudio)).map(e=>join(folder,e.name));if(!discs.length)throw Error('No songs in this folder.');
 for(const disc of discs)await work(disc);
}
const [step,folder]=process.argv.slice(2).filter(a=>a!=='--classical');
try{
 if(step==='scan'&&folder)await albums(resolve(folder),scan);else if(step==='file'&&folder)await albums(resolve(folder),file);else if(step==='index')buildIndex();
 else throw Error('Use: scan "<folder>", file "<folder>" or index');
}catch(error){console.error(error.message);process.exitCode=1;}
