import test from 'node:test';
import assert from 'node:assert/strict';
import {vlcFileId,vlcTarget} from '../core/vlc.js';
const root=String.raw`\\nas\movies`;
const db=path=>({prepare:()=>({get:()=>path?{relative_path:path}:null})});
const io={root,canonical:async path=>path,inspect:async()=>({isFile:()=>true,size:100})};
test('playback URLs accept only a registered numeric ID, never paths or command options',()=>{
 assert.equal(vlcFileId('frame-vlc://play/19'),19);
 for(const value of ['frame-vlc://play/0','frame-vlc://play/1?path=C:/secret','frame-vlc://play/1#x','frame-vlc://play/1 --extraintf=http','frame-vlc://play/%31','https://play/1','frame-vlc://play/1\n'])assert.throws(()=>vlcFileId(value));
});
test('registered video and DVD paths resolve inside the NAS; stale entries and junction escapes fail',async()=>{
 assert.equal(await vlcTarget(db(String.raw`Wajda\Film (1988)\film.m4v`),1,io),String.raw`\\nas\movies\Wajda\Film (1988)\film.m4v`);
 assert.equal(await vlcTarget(db(String.raw`Wajda\Film\VIDEO_TS\VIDEO_TS.IFO`),1,io),String.raw`dvd://\\nas\movies\Wajda\Film`);
 await assert.rejects(vlcTarget(db(null),1,io),/no longer registered/);
 await assert.rejects(vlcTarget(db('../secret.mkv'),1,io),/relative path/);
 await assert.rejects(vlcTarget(db('film.mkv'),1,{...io,canonical:async path=>path===root?root:String.raw`C:\secret.mkv`}),/inside/);
});
