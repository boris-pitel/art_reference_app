export const provider = { id: 'klassiki', name: 'Klassiki', website: 'https://klassiki.online/' };
export const inputFile = 'data/klassiki_movies.json';
export function normalize(row) {
  return {
    providerId: provider.id, providerMovieId: row.provider_movie_id,
    title: row.title, year: row.year || null, director: row.director || null,
    country: row.country || null, cast: row.cast || null,
    languageSubtitles: row.language_subtitles || null,
    runtimeMinutes: row.runtime_minutes || null, posterUrl: row.poster_url || null,
    description: row.description || null, watchUrl: row.watch_url,
    sourceUrl: row.details_url || row.source_url,
    checkedAt: row.details_checked_at_utc || row.checked_at_utc,
    detailsStatus: row.details_status || 'not_collected',
    // Country of production and generic site notices are not offer evidence.
    offers: []
  };
}
