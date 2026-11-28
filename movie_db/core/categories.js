const bad=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
export function createCategories(db){
 db.exec(`CREATE TABLE IF NOT EXISTS user_categories(id INTEGER PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,name_key TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(user_id,name_key));
 CREATE TABLE IF NOT EXISTS category_movies(category_id INTEGER NOT NULL REFERENCES user_categories(id) ON DELETE CASCADE,movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,added_at TEXT NOT NULL,PRIMARY KEY(category_id,movie_id));`);
 function owned(user,id){const row=db.prepare('SELECT id,name FROM user_categories WHERE id=? AND user_id=?').get(id,user);if(!row)throw bad('Category not found',404);return row;}
 const ids=(user,id)=>{owned(user,id);return db.prepare('SELECT movie_id FROM category_movies WHERE category_id=?').all(id).map(r=>r.movie_id);};
 return {ids,owned,
  list(user,groups){return db.prepare('SELECT id,name FROM user_categories WHERE user_id=? ORDER BY name COLLATE NOCASE,id').all(user).map(c=>({...c,count:new Set(ids(user,c.id).map(groups.workId)).size}));},
  create(user,value){if(typeof value!=='string')throw bad('Enter a category name.');const name=value.normalize('NFC').trim().replace(/\s+/g,' ');if(!name||name.length>100||/[\x00-\x1f]/.test(name))throw bad('Use a category name of 1–100 characters.');try{const result=db.prepare('INSERT INTO user_categories(user_id,name,name_key,created_at) VALUES(?,?,?,?)').run(user,name,name.toLocaleLowerCase('en-US'),new Date().toISOString());return {id:Number(result.lastInsertRowid),name};}catch(error){if(error.errcode===2067)throw bad('You already have a category with this name.',409);throw error;}},
  add(user,id,movies,groups){owned(user,id);const current=new Set(ids(user,id).map(groups.workId)),unique=[...new Set(movies.map(groups.workId))];let added=0;db.exec('BEGIN IMMEDIATE');try{const put=db.prepare('INSERT OR IGNORE INTO category_movies VALUES(?,?,?)');for(const movie of unique)if(!current.has(movie)){put.run(id,movie,new Date().toISOString());added++;}db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}return {added,total:current.size+added};},
  remove(user,id,movies,groups){owned(user,id);const works=new Set(movies.map(groups.workId)),remove=ids(user,id).filter(movie=>works.has(groups.workId(movie)));const result=db.prepare('DELETE FROM category_movies WHERE category_id=? AND movie_id IN (SELECT value FROM json_each(?))').run(id,JSON.stringify(remove));return {removed:result.changes};},
  delete(user,id){owned(user,id);db.prepare('DELETE FROM user_categories WHERE id=? AND user_id=?').run(id,user);}
 };
}
