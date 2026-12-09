import {readFile,writeFile,mkdir,stat,chmod} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

// Jellyfin's subtitle burn-in (used by Frame's browser player) reads text subtitles as UTF-8 and fails outright on
// Russian subtitles saved in the old Windows-1251 encoding. Imported subtitles in that encoding are converted to
// UTF-8 after they are moved into the library; the original bytes are kept in output/subtitle-encoding-backups.
export const defaultSubtitleBackups=resolve(dirname(fileURLToPath(import.meta.url)),'..','output','subtitle-encoding-backups');
export const textSubtitle=name=>/\.(?:srt|ass|ssa|vtt)$/i.test(name);

const validUtf8=bytes=>{try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);return true;}catch{return false;}};
const unicodeBom=bytes=>(bytes[0]===0xff&&bytes[1]===0xfe)||(bytes[0]===0xfe&&bytes[1]===0xff);

// Russian text in Windows-1251 is mostly bytes 0xC0-0xFF (а-я, А-Я) plus Ё/ё; Western and Central European 8-bit
// text is mostly ASCII letters with occasional accented bytes. Only clearly Russian text is converted.
export function windows1251Russian(bytes){
 if(!bytes.length||unicodeBom(bytes)||validUtf8(bytes))return false;
 let cyrillic=0,otherHigh=0,ascii=0;
 for(const b of bytes){if(b>=0xc0||b===0xa8||b===0xb8)cyrillic++;else if(b>=0x80)otherHigh++;else if((b>=0x41&&b<=0x5a)||(b>=0x61&&b<=0x7a))ascii++;}
 return cyrillic>=20&&cyrillic>ascii&&otherHigh<=cyrillic*0.1;
}

export async function convertImportedSubtitles(job,{backups=defaultSubtitleBackups}={}){
 const results=[];
 for(const file of job.files||[]){
  if(!file.destination||!textSubtitle(file.destination))continue;
  try{
   const bytes=await readFile(file.destination);
   if(!windows1251Russian(bytes)){if(!validUtf8(bytes)&&!unicodeBom(bytes))results.push({file:file.name,status:'unknown-encoding'});continue;}
   const backup=join(backups,job.hash,...String(file.name).split(/[\\/]/));
   await mkdir(dirname(backup),{recursive:true});
   try{await stat(backup);}catch(error){if(error.code!=='ENOENT')throw error;await writeFile(backup,bytes,{flag:'wx'});}
   const text=new TextDecoder('windows-1251').decode(bytes);
   // Some releases mark subtitles Read-only; lift the flag only for this write.
   const readOnly=!((await stat(file.destination)).mode&0o200);if(readOnly)await chmod(file.destination,0o666);
   try{await writeFile(file.destination,text,'utf8');}finally{if(readOnly)await chmod(file.destination,0o444);}
   if(!validUtf8(await readFile(file.destination)))throw new Error('Converted subtitle is not valid UTF-8.');
   results.push({file:file.name,status:'converted',from:'windows-1251'});
  }catch(error){results.push({file:file.name,status:'error',error:error.message});}
 }
 return results;
}
