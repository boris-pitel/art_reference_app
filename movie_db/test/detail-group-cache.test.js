import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';

test('detail grouping avoids catalogue loading and survives unrelated importer updates',()=>{
  const folder=mkdtempSync(join(tmpdir(),'frame-detail-cache-'));
  const path=join(folder,'movies.sqlite'),db=openDatabase(path),writer=openDatabase(path);
  try {
    db.exec('CREATE TABLE movie_external_ids(movie_id INTEGER,source TEXT,external_id TEXT)');
    db.prepare("INSERT INTO movies(id,title,year,director,content_type) VALUES(1,'First title',2000,'Director','film'),(2,'Translated title',2001,'Director','film')").run();
    db.prepare("INSERT INTO movie_external_ids(movie_id,source,external_id) VALUES(1,'tmdb','movie:123'),(2,'tmdb','movie:123')").run();
    const guarded={prepare(sql){assert.ok(!/cast_text|provider_movies|availability/i.test(sql),'details must not load the browsing catalogue');return db.prepare(sql);}};
    const browser=createBrowserCatalogue(guarded),first=browser.groups();
    assert.deepEqual(first.members(2),[1,2]);assert.equal(first.workId(2),1);
    assert.equal(browser.groups(),first);
    writer.prepare("UPDATE movies SET description='Updated plot' WHERE id=2").run();
    assert.equal(browser.groups(),first,'external plot updates retain identity groups');
    writer.prepare("UPDATE movie_external_ids SET external_id='movie:456' WHERE movie_id=2").run();
    const changed=browser.groups();assert.notEqual(changed,first);assert.deepEqual(changed.members(2),[2]);
    db.prepare("UPDATE movie_external_ids SET external_id='movie:123' WHERE movie_id=2").run();
    assert.deepEqual(browser.groups().members(2),[1,2],'same-connection identity updates invalidate too');
  } finally {writer.close();db.close();rmSync(folder,{recursive:true,force:true});}
});
