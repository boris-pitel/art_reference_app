export function durationSeconds(value) {
  if (typeof value !== 'string') return null;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(value);
  if (!match) return null;
  const seconds = Math.round(Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0));
  return seconds > 0 ? seconds : null;
}
const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
const names = value => array(value).map(item => typeof item === 'string' ? item : item?.name).filter(Boolean);
export function criterionReleaseYear(mediaId, year) {
  // Criterion's listing uses a later release date for this 1967 film.
  // https://www.criterionchannel.com/brief-encounters
  return mediaId === 'QwKskvpe' ? 1967 : year;
}
export function catalogueOnly(item, checkedAt) {
  const seconds = Number.isInteger(item.duration) && item.duration > 0 ? item.duration : null;
  return {
    providerId: 'criterion', providerMovieId: item.mediaid, title: item.title,
    year: criterionReleaseYear(item.mediaid, /^\d{4}/.test(item.release_date || '') ? Number(item.release_date.slice(0,4)) : null),
    durationSeconds: seconds, runtimeMinutes: seconds ? Math.max(1,Math.round(seconds / 60)) : null,
    director: null, country: null, cast: null, genres: null, spokenLanguages: null,
    posterUrl: null, description: null, subtitles: null, languageSubtitles: null,
    watchUrl: `https://www.criterionchannel.com/search?q=${encodeURIComponent(item.title)}`,
    sourceUrl: 'https://www.criterionchannel.com/all-films', checkedAt,
    detailsStatus: 'catalogue_only: detail page returned HTTP 404', offers: [], rawSource: { catalogue: item }
  };
}
export function parseDetails(html, item, checkedAt) {
  if (/not currently available in your location|<title>Geo Block/i.test(html)) throw new Error('Criterion region block');
  const documents = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .flatMap(match => { const value = JSON.parse(match[1]); return array(value).flatMap(doc => doc['@graph'] || doc); });
  const hasType = (document, type) => array(document['@type']).includes(type);
  const movieDocument = documents.find(doc => hasType(doc, 'Movie'));
  const video = documents.find(doc => hasType(doc, 'VideoObject'));
  const movie = movieDocument || (item.contentType === 'series' ? video : null);
  if (!movie || !video || !movie.name) throw new Error('Missing Movie/VideoObject metadata');
  const canonical = new URL(movie.url || video.url);
  if (canonical.hostname !== 'www.criterionchannel.com' || canonical.pathname.split('/')[2] !== item.mediaid) throw new Error('Film identity mismatch');
  const seconds = durationSeconds(movie.duration || video.duration) || (Number.isInteger(item.duration) && item.duration > 0 ? item.duration : null);
  const release = movie.datePublished || item.release_date;
  const year = /^\d{4}/.test(release || '') ? Number(release.slice(0, 4)) : null;
  const artwork = array(movie.image || video.thumbnailUrl)[0];
  return {
    providerId: 'criterion', providerMovieId: item.mediaid, title: movie.name,
    year: criterionReleaseYear(item.mediaid, year), director: names(movie.director || video.director).join(', ') || null,
    country: names(movie.countryOfOrigin).join(' / ') || null,
    cast: names(movie.actor || video.actor).join(', ') || null,
    durationSeconds: seconds, runtimeMinutes: seconds ? Math.max(1, Math.round(seconds / 60)) : null,
    genres: names(movie.genre || video.genre), spokenLanguages: names(movie.inLanguage || video.inLanguage),
    subtitles: null, languageSubtitles: null,
    posterUrl: typeof artwork === 'string' ? artwork : artwork?.url || null,
    description: movie.description || video.description || null,
    watchUrl: canonical.href, sourceUrl: canonical.href, checkedAt, detailsStatus: 'ok', offers: [],
    rawSource: { catalogue: item, movie: movieDocument || null, video }
  };
}

export async function fetchCatalogue(getPage, report = () => {}) {
  const items = [], ids = new Set(), keys = new Set();
  let key = null, total = null;
  do {
    const pageKey = key == null ? '<first>' : String(key);
    if (keys.has(pageKey)) throw new Error('Repeated pagination key');
    keys.add(pageKey);
    const page = await getPage(key);
    if (!Array.isArray(page.items) || !Number.isInteger(page.total) || !page.paging || page.total < 1) throw new Error('Invalid catalogue response');
    if (total != null && total !== page.total) throw new Error('Catalogue total changed during collection; retry');
    total = page.total;
    if (!page.items.length) throw new Error('Unexpected empty catalogue page');
    for (const item of page.items) {
      if (!/^[a-zA-Z0-9_-]+$/.test(item.mediaid || '') || !item.title || !['film','series'].includes(item.contentType)) throw new Error(`Invalid catalogue item: ${item.mediaid} (${item.contentType})`);
      if (ids.has(item.mediaid)) throw new Error(`Duplicate catalogue ID: ${item.mediaid}`);
      ids.add(item.mediaid); items.push(item);
    }
    report(items.length, total);
    key = page.paging.next_pagination_key;
    if (keys.size > 1000) throw new Error('Pagination safety limit reached');
  } while (key != null && key !== '');
  if (items.length !== total) throw new Error(`Catalogue incomplete: ${items.length}/${total}`);
  return { items, total };
}
