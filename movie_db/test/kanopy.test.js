import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {provider,normalize,inputFile} from '../providers/kanopy/index.js';
import {validate} from '../core/validate.js';
import {matchesStyle} from '../public/styles.js';
test('hand-picked Kanopy films are valid and free in the US',()=>{
 const rows=validate(JSON.parse(readFileSync(new URL('../'+inputFile,import.meta.url),'utf8')).map(normalize),provider);
 assert.ok(rows.length>=2);
 for(const row of rows){assert.match(row.watchUrl,/^https:\/\/www\.kanopy\.com\/en\/product\//);assert.deepEqual(row.offers.map(o=>[o.countryCode,o.accessType]),[['US','free']]);}
 for(const title of ['In Bloom','My Happy Family'])assert.ok(matchesStyle(rows.find(r=>r.title===title),'georgian-cinema','nanaekvtimishvili'),title);
});
