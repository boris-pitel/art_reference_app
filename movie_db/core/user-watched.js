// Films each account has marked as watched, newest first.
export function createUserWatched(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS user_watched (
    user_id TEXT NOT NULL,
    movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (user_id, movie_id)
  )`);
  const read = db.prepare('SELECT movie_id,added_at FROM user_watched WHERE user_id=? ORDER BY added_at DESC,movie_id');
  const insert = db.prepare('INSERT OR IGNORE INTO user_watched (user_id,movie_id,added_at) VALUES (?,?,?)');
  const remove = db.prepare('DELETE FROM user_watched WHERE user_id=? AND movie_id=?');
  const removeMany = db.prepare('DELETE FROM user_watched WHERE user_id=? AND movie_id IN (SELECT value FROM json_each(?))');
  return {
    items: user => read.all(user),
    ids: user => new Set(read.all(user).map(row => row.movie_id)),
    save: (user, movie) => insert.run(user, movie, new Date().toISOString()),
    remove: (user, movie) => remove.run(user, movie),
    removeMany: (user, movies) => removeMany.run(user, JSON.stringify(movies)),
  };
}
