import {loadEnvFile} from 'node:process';
import {resolve} from 'node:path';
import {createTmdb} from '../../enrichment/tmdb.js';
import {directorKey, searchText} from '../../public/catalogue.js';

const key = value => searchText(value || '').replace(/[^\p{L}\p{N}]/gu, '');
const personKey = value => key(value).replace(/[ьъ]/g, '');
const directorAliases = [
  ['Лидия Боброва','Lidiya Bobrova'],
  ['Александр Пархоменко','Aleksandr Parkhomenko'],
  ['Жан-Жак Анно','Jean-Jacques Annaud'],
  ['Габриэль Аксель','Gabriel Axel'],
  ['Сара Хардинг','Sarah Harding'],
  ['Золтан Фабри','Fábri Zoltán'],
  ['Мэл Гибсон','Мел Гибсон'],
  ['Филиппом Сэвиллой','Philip Saville'],
  ['Фреда Циннеманна','Fred Zinnemann'],
];

export async function enrichRecords(records, root) {
  try { loadEnvFile(resolve(root, '.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const client = createTmdb(resolve(root, 'data/azbyka-tmdb-cache'), {
    token:process.env.TMDB_READ_ACCESS_TOKEN, apiKey:process.env.TMDB_API_KEY,
    intervalMs:120, maxRequests:1000,
  });
  const report = [];
  for (const row of records) {
    const query = row.title.split(/[(/]/)[0].replace(/[«»]/g, '').trim();
    const queries = [...new Set([query,...row.title.split('/').map(value => value.replace(/\(.*?\)/g, '').trim()).filter(Boolean)])];
    const titles = new Set([key(row.title),...queries.map(key)]);
    const matches = [];
    const considered = [];
    for (const type of ['movie','tv']) {
      const found = new Map();
      for (const title of queries) {
        const {data:search} = await client.request('/search/' + type, {query:title,language:'ru-RU',include_adult:'false'});
        for (const candidate of search.results || []) found.set(candidate.id, candidate);
      }
      for (const candidate of found.values()) {
        if (![candidate.title,candidate.name,candidate.original_title,candidate.original_name].some(title => title && titles.has(key(title)))) continue;
        const year = Number((candidate.release_date || candidate.first_air_date || '').slice(0,4)) || null;
        if (row.year && (!year || Math.abs(year - row.year) > 1)) continue;
        const {data:detail} = await client.request('/' + type + '/' + candidate.id, {
          language:'ru-RU', append_to_response:type === 'movie' ? 'credits,external_ids' : 'aggregate_credits,external_ids',
        });
        const credits = detail.credits || detail.aggregate_credits;
        const directors = (credits?.crew || []).filter(person => person.job === 'Director' || person.jobs?.some(job => job.job === 'Director'));
        const sourceDirector = personKey(row.director);
        const directorMatch = directors.some(person => sourceDirector && [person.name,person.original_name]
          .some(name => name && sourceDirector.includes(personKey(name)))) ||
          directorAliases.some(([russian,alias]) => personKey(row.director || row.description).includes(personKey(russian)) &&
            directors.some(person => [person.name,person.original_name].some(name => personKey(name) === personKey(alias))));
        const sourceCast = personKey(row.cast);
        const castMatches = (credits?.cast || []).filter(person => [person.name,person.original_name]
          .some(name => name && personKey(name).length > 5 && sourceCast.includes(personKey(name)))).length;
        considered.push({type,id:candidate.id,title:detail.title || detail.name,year,
          directors:directors.map(person => person.name),directorMatch,castMatches});
        if (directorMatch || castMatches >= 2) matches.push({type,id:candidate.id,year,directorMatch,castMatches});
      }
    }
    if (matches.length !== 1) {
      report.push({title:row.title,status:'unmatched',candidates:considered});
      continue;
    }
    const match = matches[0];
    const {data:english} = await client.request('/' + match.type + '/' + match.id, {
      append_to_response:match.type === 'movie' ? 'credits,external_ids' : 'aggregate_credits,external_ids',
    });
    const credits = english.credits || english.aggregate_credits;
    const director = [...new Set((credits?.crew || []).filter(person => person.job === 'Director' ||
      person.jobs?.some(job => job.job === 'Director')).map(person => person.name))].join('; ');
    row.rawSource.sourceMetadata = {title:row.title,year:row.year,director:row.director,cast:row.cast,country:row.country};
    row.rawSource.sourceDescription = row.description;
    row.rawSource.tmdbId = match.type + ':' + match.id;
    row.rawSource.imdbId = english.imdb_id || english.external_ids?.imdb_id || null;
    row.rawSource.originalTitle = english.original_title || english.original_name;
    row.rawSource.evidence = {...match, method:'Russian title, compatible year when supplied, and matching director or at least two cast credits'};
    row.title = english.title || english.name;
    row.year = match.year || row.year;
    row.director = director || row.director;
    row.cast = (credits?.cast || []).slice(0,40).map(person => person.name).join('; ') || row.cast;
    row.country = english.production_countries?.map(country => country.name).join(' / ') || row.country;
    row.description = english.overview?.trim() || row.description;
    row.genres = english.genres?.map(genre => genre.name) || row.genres;
    row.contentType = match.type === 'tv' ? 'series' : 'film';
    row.directorScope = row.contentType === 'series' ? 'series_episodes' : 'work';
    row.runtimeMinutes = match.type === 'movie' && english.runtime > 0 ? english.runtime : null;
    row.posterUrl = english.poster_path ? 'https://image.tmdb.org/t/p/w500' + english.poster_path : row.posterUrl;
    report.push({source:row.rawSource.sourceTitle,title:row.title,status:'matched',tmdbId:row.rawSource.tmdbId});
  }
  return report;
}

export function existingMovieResolver(db) {
  const identities = new Map();
  function add(identity, id) {
    if (!identities.has(identity)) identities.set(identity, []);
    identities.get(identity).push(id);
  }
  for (const row of db.prepare('SELECT movie_id,source_url FROM provider_movies ORDER BY movie_id').all()) {
    const identity = row.source_url.match(/^https:\/\/www\.themoviedb\.org\/(movie|tv)\/(\d+)\/?$/);
    if (identity) add(identity[1] + ':' + identity[2], row.movie_id);
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get()) {
    for (const row of db.prepare("SELECT movie_id,source,external_id FROM movie_external_ids ORDER BY movie_id").all()) add(row.source + ':' + row.external_id, row.movie_id);
  }
  const titleMatches = new Map();
  for (const movie of db.prepare('SELECT id,title,year,director,content_type FROM movies ORDER BY id').all()) {
    if (!movie.year || !movie.director) continue;
    const identity = JSON.stringify([key(movie.title),movie.year,movie.content_type,directorKey(movie.director)]);
    if (!titleMatches.has(identity)) titleMatches.set(identity, movie.id);
  }
  return row => {
    const tmdb = row.rawSource?.tmdbId, imdb = row.rawSource?.imdbId;
    const ids = identities.get(tmdb) || identities.get('tmdb:' + tmdb) || (imdb && identities.get('imdb:' + imdb));
    if (ids?.length) return Math.min(...ids);
    const titles = new Set([row.title,row.rawSource?.originalTitle,row.rawSource?.sourceTitle].filter(Boolean).map(key));
    if (row.year && row.director) for (const title of titles) {
      const id = titleMatches.get(JSON.stringify([title,row.year,row.contentType,directorKey(row.director)]));
      if (id != null) return id;
    }
    return null;
  };
}
