import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { searchText } from './public/catalogue.js';

const root = dirname(fileURLToPath(import.meta.url));
export function createApp(databasePath = resolve(root, 'data/movies.sqlite')) {
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS watchlist (movie_id INTEGER PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE, added_at TEXT NOT NULL)');
  const server = createServer(async (req, res) => {
    const send = (status, data, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/watchlist' && req.method === 'GET') return send(200, { items: db.prepare('SELECT * FROM watchlist ORDER BY added_at DESC,movie_id').all() });
      if (/^\/api\/watchlist\/\d+$/.test(url.pathname) && ['PUT','DELETE'].includes(req.method)) {
        const host = req.headers.host;
        if (!host || (req.headers.origin && req.headers.origin !== 'http://' + host) || req.headers['sec-fetch-site'] === 'cross-site' || req.headers['content-type'] !== 'application/json') return send(403,{error:'Only same-origin JSON requests are allowed'});
        const id = Number(url.pathname.split('/').pop());
        if (!Number.isSafeInteger(id) || !db.prepare('SELECT id FROM movies WHERE id=?').get(id)) return send(404,{error:'Movie not found'});
        if (req.method === 'PUT') db.prepare('INSERT OR IGNORE INTO watchlist (movie_id,added_at) VALUES (?,?)').run(id,new Date().toISOString());
        else db.prepare('DELETE FROM watchlist WHERE movie_id=?').run(id);
        return send(200,{saved:req.method==='PUT',movieId:id});
      }
      if (req.method !== 'GET') return send(405, { error: 'Method not allowed' });
      if (url.pathname === '/api/catalogue') {
        const movies = db.prepare(`SELECT * FROM movies ORDER BY title COLLATE NOCASE`).all();
        const plotRows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movie_plots'").get() ? db.prepare('SELECT movie_id,plot FROM movie_plots').all() : [];
        const extraText = new Map(); for (const plot of plotRows) extraText.set(plot.movie_id,(extraText.get(plot.movie_id)||'') + ' ' + plot.plot);
        const listings = db.prepare(`SELECT pm.*,p.id AS provider_key,p.name,p.website FROM provider_movies pm JOIN providers p ON p.id=pm.provider_id`).all();
        const offers = db.prepare('SELECT * FROM availability').all();
        const byListing = new Map();
        for (const offer of offers) {
          if (!byListing.has(offer.provider_movie_id)) byListing.set(offer.provider_movie_id, []);
          byListing.get(offer.provider_movie_id).push(offer);
        }
        const byMovie = new Map();
        for (const listing of listings) {
          const { movie_id } = listing;
          if (!byMovie.has(movie_id)) byMovie.set(movie_id, []);
          byMovie.get(movie_id).push({ ...listing, offers: byListing.get(listing.id) || [] });
        }
        for (const movie of movies) {
          const linked = byMovie.get(movie.id) || [];
          movie.search_text = searchText({ movie, listings: linked, extendedPlot:extraText.get(movie.id) });
          movie.checked_at = linked.map(p => p.checked_at).sort().at(-1) || null;
          movie.providers = linked.map(p => ({ id: p.provider_key, name: p.name }));
        }
        return send(200, { movies, providers: db.prepare('SELECT * FROM providers ORDER BY name').all() });
      }
      if (/^\/api\/movies\/\d+$/.test(url.pathname)) {
        const id = Number(url.pathname.split('/').pop());
        const movie = db.prepare('SELECT * FROM movies WHERE id=?').get(id);
        if (!movie) return send(404, { error: 'Movie not found' });
        movie.extendedPlots = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movie_plots'").get() ? db.prepare('SELECT source,imdb_id,plot,source_url,checked_at FROM movie_plots WHERE movie_id=?').all(id) : [];
        movie.listings = db.prepare(`SELECT pm.*,p.name FROM provider_movies pm JOIN providers p ON p.id=pm.provider_id WHERE pm.movie_id=?`).all(id);
        for (const listing of movie.listings) listing.offers = db.prepare('SELECT country_code,access_type,url FROM availability WHERE provider_movie_id=?').all(listing.id);
        return send(200, movie);
      }
      const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/catalogue.js': ['catalogue.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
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
