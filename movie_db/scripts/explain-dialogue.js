import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync('data/ai-search-trial-v4-frozen/isearch.sqlite.candidates.sqlite',{readOnly:true});
for(const join of ['JOIN','CROSS JOIN'])console.log(join,db.prepare(`EXPLAIN QUERY PLAN SELECT p.source_rowid FROM passage_fts ${join} passages p ON p.id=passage_fts.rowid WHERE passage_fts MATCH ? AND p.source='subtitle' AND p.movie_id IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ?`).all('dialogue : "archie leach"','[18259]',1200));
db.close();
