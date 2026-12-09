import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,chmodSync,statSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {windows1251Russian,convertImportedSubtitles} from '../downloads/subtitles.js';

// Minimal Windows-1251 encoder for Russian test text: А-я → 0xC0-0xFF, Ё/ё → 0xA8/0xB8, ASCII unchanged.
const cp1251=text=>Buffer.from([...text].map(ch=>{const c=ch.codePointAt(0);if(c<0x80)return c;if(c>=0x410&&c<=0x44f)return c-0x410+0xc0;if(c===0x401)return 0xa8;if(c===0x451)return 0xb8;throw Error('not encodable '+ch);}));
const russian='1\r\n00:00:03,500 --> 00:00:07,300\r\n<i>Кинокомпании и телевидение Токио представляют</i>\r\n\r\n2\r\n00:00:08,500 --> 00:00:11,700\r\nФильм Анджея Вайды. Всё ещё впереди.\r\n';

test('only Russian Windows-1251 subtitles are detected for conversion',()=>{
 assert.equal(windows1251Russian(cp1251(russian)),true);
 assert.equal(windows1251Russian(Buffer.from(russian,'utf8')),false,'already UTF-8');
 assert.equal(windows1251Russian(Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(russian,'utf16le')])),false,'UTF-16 with BOM');
 // Polish in Windows-1250 and French in Windows-1252: mostly ASCII letters with a few accented bytes.
 const polish=Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\nDzie\xf1 dobry, prosz\xea pa\xf1stwa. Jak si\xea masz? Wszystko w porz\xb9dku.\r\n','latin1');
 const french=Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\nJe ne sais pas o\xf9 il est all\xe9. C\'\xe9tait un \xe9t\xe9 tr\xe8s chaud.\r\n','latin1');
 assert.equal(windows1251Russian(polish),false);
 assert.equal(windows1251Russian(french),false);
});

test('imported Russian subtitles are converted in place with a backup, read-only flags kept',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-subs-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const film=join(dir,'library','Film (1994)');mkdirSync(film,{recursive:true});
 const ru=join(film,'Film.rus.srt'),en=join(film,'Film.eng.srt'),video=join(film,'Film.avi'),locked=join(film,'Film.ru2.srt');
 writeFileSync(ru,cp1251(russian));writeFileSync(en,'1\r\n00:00:01,000 --> 00:00:02,000\r\nHello\r\n');writeFileSync(video,'video');writeFileSync(locked,cp1251(russian));chmodSync(locked,0o444);
 const job={hash:'ABC123',files:[{name:'Film.rus.srt',destination:ru},{name:'Film.eng.srt',destination:en},{name:'Film.avi',destination:video},{name:'Sub\\Film.ru2.srt',destination:locked}]};
 const results=await convertImportedSubtitles(job,{backups:join(dir,'backups')});
 assert.deepEqual(results.map(r=>[r.file,r.status]),[['Film.rus.srt','converted'],['Sub\\Film.ru2.srt','converted']]);
 assert.equal(readFileSync(ru,'utf8'),russian);
 assert.equal(readFileSync(locked,'utf8'),russian);
 assert.equal(statSync(locked).mode&0o200,0,'read-only flag restored');
 assert.deepEqual(readFileSync(join(dir,'backups','ABC123','Film.rus.srt')),cp1251(russian));
 assert.deepEqual(readFileSync(join(dir,'backups','ABC123','Sub','Film.ru2.srt')),cp1251(russian));
 // A second pass finds nothing to convert and keeps the original backup.
 assert.deepEqual(await convertImportedSubtitles(job,{backups:join(dir,'backups')}),[]);
 assert.deepEqual(readFileSync(join(dir,'backups','ABC123','Film.rus.srt')),cp1251(russian));
});
