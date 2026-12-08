// Links to critic sites for one film. Most catalogue entries have no IMDb ID, so most links are searches.
const encode = encodeURIComponent;
const google = query => 'https://www.google.com/search?q=' + encode(query);

export function imdbId(movie) {
  return (movie.extendedPlots || []).map(plot => plot.imdb_id).find(id => /^tt\d{5,10}$/.test(id || '')) || null;
}

export function criticLinks(movie) {
  const title = String(movie?.title || '').trim();
  if (!title) return [];
  const year = Number.isInteger(movie.year) ? String(movie.year) : '';
  const quoted = `"${title}"${year ? ' ' + year : ''}`;
  const imdb = imdbId(movie);
  // Russian articles use the Russian title, so these searches are unquoted and add the director to stay on the right film.
  const russian = [title, year, String(movie.director || '').split(',')[0].trim()].filter(Boolean).join(' ');
  return [
    { group: 'English', label: imdb ? 'IMDb critic reviews' : 'IMDb', url: imdb ? `https://www.imdb.com/title/${imdb}/externalreviews/` : `https://www.imdb.com/find/?s=tt&q=${encode(year ? `${title} ${year}` : title)}` },
    { group: 'English', label: 'Rotten Tomatoes', url: 'https://www.rottentomatoes.com/search?search=' + encode(title) },
    { group: 'English', label: 'Metacritic', url: `https://www.metacritic.com/search/${encode(title)}/?category=2` },
    { group: 'English', label: 'Letterboxd', url: `https://letterboxd.com/search/films/${encode(title)}/` },
    { group: 'English', label: 'Essays: Criterion, RogerEbert.com, Senses of Cinema, MUBI, BFI', url: google(`${quoted} (site:criterion.com OR site:rogerebert.com OR site:sensesofcinema.com OR site:mubi.com OR site:bfi.org.uk)`) },
    { group: 'English', label: 'All reviews', url: google(`${quoted} film review`) },
    { group: 'Russian', label: 'Кинопоиск', url: 'https://www.kinopoisk.ru/index.php?kp_query=' + encode(title) },
    { group: 'Russian', label: '«Искусство кино» и «Сеанс»', url: google(`${russian} (site:kinoart.ru OR site:seance.ru)`) },
    { group: 'Russian', label: 'Рецензии', url: google(`${russian} фильм рецензия`) },
  ];
}
