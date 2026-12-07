// A disposable, generation-checked copy of the compact SQLite vectors.
// One sequential read avoids rebuilding typed arrays from hundreds of thousands of rows.
// Node refuses single reads/writes over 2 GiB, and the snapshot outgrew that, so all I/O and hashing is chunked.
import {openSync,closeSync,writeSync,readSync,fstatSync,renameSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {threadId} from 'node:worker_threads';
const HEADER=4096,MAGIC='FRMVEC01',CHUNK=1<<30;
const fields={vectors:Int8Array,ids:Uint32Array,movieIds:Uint32Array,sourceRows:Float64Array,subtitles:Uint8Array,scales:Float64Array};
function hashChunks(hash,buffer,chunk){for(let at=0;at<buffer.length;at+=chunk)hash.update(buffer.subarray(at,Math.min(buffer.length,at+chunk)));}
export function readVectorSnapshot(path,key,{chunkBytes=CHUNK}={}){
 if(!path)return null;
 let fd;
 try{
  fd=openSync(path,'r');
  const size=fstatSync(fd).size;
  if(size<HEADER)return null;
  const data=Buffer.allocUnsafe(size);
  for(let done=0;done<size;){const read=readSync(fd,data,done,Math.min(chunkBytes,size-done),done);if(!read)return null;done+=read;}
  if(data.toString('ascii',0,8)!==MAGIC)return null;
  const length=data.readUInt32LE(8);
  if(length<2||length>HEADER-16)return null;
  const meta=JSON.parse(data.toString('utf8',16,16+length));
  if(meta.key!==key||meta.bytes!==data.length)return null;
  const hash=createHash('sha256');hashChunks(hash,data.subarray(HEADER),chunkBytes);
  if(hash.digest('hex')!==meta.sha256)return null;
  if(!Number.isInteger(meta.count)||meta.count<0||!Number.isInteger(meta.dimensions)||meta.dimensions<0||meta.dimensions>4096||
   !Number.isInteger(meta.maxMovieId)||meta.maxMovieId<0||meta.maxMovieId>10000000||!Number.isInteger(meta.totalMovies)||meta.totalMovies<0||meta.totalMovies>meta.count)return null;
  const result={dimensions:meta.dimensions,maxMovieId:meta.maxMovieId,totalMovies:meta.totalMovies};
  let offset=HEADER;
  for(const [name,Type] of Object.entries(fields)){
   offset=Math.ceil(offset/8)*8;
   const count=name==='vectors'?meta.count*meta.dimensions:meta.count,bytes=count*Type.BYTES_PER_ELEMENT;
   if(!Number.isSafeInteger(bytes)||offset+bytes>data.length)return null;
   result[name]=new Type(data.buffer,data.byteOffset+offset,count);offset+=bytes;
  }
  if(offset!==data.length)return null;
  return result;
 }catch{return null;}
 finally{if(fd!==undefined)try{closeSync(fd);}catch{}}
}
export function writeVectorSnapshot(path,key,state,{chunkBytes=CHUNK}={}){
 if(!path)return;
 const temp=path+`.${process.pid}.${threadId}.tmp`;
 let fd;
 try{
  fd=openSync(temp,'w');
  const header=Buffer.alloc(HEADER),hash=createHash('sha256');
  let position=0;
  const write=buffer=>{let done=0;while(done<buffer.length)done+=writeSync(fd,buffer,done,Math.min(chunkBytes,buffer.length-done),position+done);position+=buffer.length;};
  write(header);
  for(const name of Object.keys(fields)){
   const padding=Buffer.alloc((8-position%8)%8);write(padding);hash.update(padding);
   const array=state[name],bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength);
   write(bytes);hashChunks(hash,bytes,chunkBytes);
  }
  const meta=Buffer.from(JSON.stringify({key,count:state.ids.length,dimensions:state.dimensions,maxMovieId:state.maxMovieId,totalMovies:state.totalMovies,bytes:position,sha256:hash.digest('hex')}));
  if(meta.length>HEADER-16)throw new Error('Vector snapshot header too large');
  header.write(MAGIC,0,'ascii');header.writeUInt32LE(meta.length,8);meta.copy(header,16);
  position=0;write(header);closeSync(fd);fd=undefined;
  renameSync(temp,path);
 }catch{
  // Search can always fall back to SQLite when an optional snapshot cannot be written.
  if(fd!==undefined)try{closeSync(fd);}catch{}
  try{unlinkSync(temp);}catch{}
 }
}
// Only the 4 KiB header, so callers can check freshness without reading gigabytes.
export function readVectorSnapshotKey(path){
 let fd;
 try{
  fd=openSync(path,'r');const header=Buffer.alloc(HEADER);
  if(readSync(fd,header,0,HEADER,0)!==HEADER||header.toString('ascii',0,8)!==MAGIC)return null;
  const length=header.readUInt32LE(8);if(length<2||length>HEADER-16)return null;
  return JSON.parse(header.toString('utf8',16,16+length)).key??null;
 }catch{return null;}
 finally{if(fd!==undefined)try{closeSync(fd);}catch{}}
}
