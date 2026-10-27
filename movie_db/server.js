import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
export function createApp(databasePath = resolve(root, 'data/movies.sqlite')) {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  const server = createServer(async (req, res) => {
    const send = (status, data, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
    };
    try {
      if (req.method !== 'GET') return send(405, { error: 'Method not allowed' });
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/catalogue') {
        const movies = db.prepare(`SELECT id,title,year,director,country,poster_url FROM movies ORDER BY title COLLATE NOCASE`).all();
        const listings = db.prepare(`SELECT pm.movie_id,p.id,p.name FROM provider_movies pm JOIN providers p ON p.id=pm.provider_id`).all();
        const byMovie = new Map();
        for (const { movie_id, id, name } of listings) {
          if (!byMovie.has(movie_id)) byMovie.set(movie_id, []);
          byMovie.get(movie_id).push({ id, name });
        }
        for (const movie of movies) movie.providers = byMovie.get(movie.id) || [];
        return send(200, { movies, providers: db.prepare('SELECT * FROM providers ORDER BY name').all() });
      }
      if (/^\/api\/movies\/\d+$/.test(url.pathname)) {
        const id = Number(url.pathname.split('/').pop());
        const movie = db.prepare('SELECT * FROM movies WHERE id=?').get(id);
        if (!movie) return send(404, { error: 'Movie not found' });
        movie.listings = db.prepare(`SELECT pm.*,p.name FROM provider_movies pm JOIN providers p ON p.id=pm.provider_id WHERE pm.movie_id=?`).all(id);
        for (const listing of movie.listings) listing.offers = db.prepare('SELECT country_code,access_type,url FROM availability WHERE provider_movie_id=?').all(listing.id);
        return send(200, movie);
      }
      const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
      if (!files[url.pathname]) return send(404, { error: 'Not found' });
      const [file, type] = files[url.pathname];
      return send(200, await readFile(resolve(root, 'public', file)), `${type}; charset=utf-8`);
    } catch (error) { console.error(error); send(500, { error: 'Unable to load catalogue' }); }
  });
  server.on('close', () => db.close());
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const port = Number(process.env.PORT || 4318);
    const server = createApp();
    server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => console.log(`Movie Library: http://127.0.0.1:${port}`));
  } catch (error) { console.error(`Cannot open movie database. Run collection and import first. ${error.message}`); process.exitCode = 1; }
}
