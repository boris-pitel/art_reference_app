export function ensureCreditScope(db){if(!db.prepare('PRAGMA table_info(movies)').all().some(c=>c.name==='director_scope'))db.exec("ALTER TABLE movies ADD COLUMN director_scope TEXT CHECK(director_scope IN ('work','series_episodes'))");}
export const hasEpisodeCredits=movie=>movie.director_scope==='series_episodes';
