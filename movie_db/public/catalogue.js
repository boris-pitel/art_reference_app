export const countryName=value=>value?.trim()&&value.trim().toLowerCase()!=='unknown'?value.trim():'unknown';
export function searchText(value) {
  const flatten = item => item == null ? '' : typeof item === 'object' ? Object.values(item).map(flatten).join(' ') : String(item);
  return flatten(value).normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}
export function compareMovies(a, b, order) {
  const title = () => a.title.localeCompare(b.title);
  if (order === 'title') return title();
  if (order === 'checked-newest' || order === 'checked-oldest') {
    const left = Date.parse(a.checked_at), right = Date.parse(b.checked_at);
    const missing = Number(!Number.isFinite(left)) - Number(!Number.isFinite(right));
    return missing || (Number.isFinite(left) && Number.isFinite(right) ? (order === 'checked-newest' ? right - left : left - right) : 0) || title();
  }
  return (a.year == null) - (b.year == null) || (order === 'newest' ? (b.year || 0) - (a.year || 0) : (a.year || 0) - (b.year || 0)) || title();
}

export function movieGenres(movie) {
  try { const values = JSON.parse(movie.genres_json || "[]"); return Array.isArray(values) ? values.filter(v => typeof v === "string" && v.trim()) : []; } catch { return []; }
}
