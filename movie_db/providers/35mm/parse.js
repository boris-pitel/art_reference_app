export const host = 'https://35mm.online';
export const api = 'https://cms.35mm.online/umbraco/api/';
export const categories = ['feature-films', 'documentary', 'animation'];
export function sourceUrl(value) {
  const url = new URL(value, host);
  if (url.origin !== host || url.protocol !== 'https:') throw new Error('Unexpected 35mm source host');
  return url.href;
}
export function categoryOf(value) {
  const parts = new URL(sourceUrl(value)).pathname.split('/');
  if (parts.length !== 5 || parts[1] !== 'en' || parts[2] !== 'vod' || !categories.includes(parts[3]) || !parts[4]) throw new Error('35mm asset outside film scope');
  return parts[3];
}
export function content(payload) {
  if (payload?.statusCode !== 200 || payload.culture?.toLowerCase() !== 'en-us' || !payload.content) throw new Error('Invalid 35mm English content response');
  return payload.content;
}
export function filterOrigin(payload, category) {
  const model = content(payload).listView;
  if (model?.loadItemsEndpoint !== 'umbraco/api/search' || !Array.isArray(model.filters)) throw new Error('Missing 35mm category filters');
  const query = new URLSearchParams();
  for (const f of model.filters) {
    if (f.type === 4) {
      if (!Array.isArray(f.value?.value) || f.value.value.length !== 2 || !f.value.value.every(Number.isFinite)) throw new Error('Invalid 35mm range filter');
      query.set(f.field + '.4', f.value.value.join(','));
    }
  }
  if (!query.has('parentID.4')) throw new Error('Missing 35mm category identity filter');
  return `${host}/en/vod/${category}?${query}`;
}
export async function fetchCatalogue(get, report = () => {}) {
  const groups = [], items = [], ids = new Set(), urls = new Set();
  for (const category of categories) {
    const origin = filterOrigin(await get(api + 'content', `${host}/en/vod/${category}`), category);
    let total = null, pages = null;
    const manifest = [], local = new Set();
    for (let page = 1; pages === null || page <= pages; page++) {
      if (page > 1000) throw new Error('Excessive 35mm pagination');
      const payload = await get(api + `search?page=${page}&limit=48`, origin);
      if (!Number.isInteger(payload.totalItems) || payload.totalItems < 1 || !Number.isInteger(payload.pageCount) || payload.pageCount < 1) throw new Error('Invalid 35mm catalogue totals');
      total ??= payload.totalItems; pages ??= payload.pageCount;
      if (payload.pageNumber !== page || total !== payload.totalItems || pages !== payload.pageCount || pages !== Math.ceil(total / 48)) throw new Error('Changing or inconsistent 35mm pagination');
      if (!Array.isArray(payload.records) || payload.records.length !== Math.min(48, total - (page - 1) * 48)) throw new Error('Incomplete 35mm catalogue page');
      for (const record of payload.records) {
        if (record.type !== 'Asset' || !Number.isInteger(record.favoriteModel?.id) || record.favoriteModel.id < 1) throw new Error('Invalid 35mm catalogue asset');
        const url = sourceUrl(record.url), id = String(record.favoriteModel.id);
        if (categoryOf(url) !== category) throw new Error('35mm catalogue scope mismatch');
        if (local.has(id)) throw new Error('Duplicate 35mm asset within category');
        local.add(id);
        if (ids.has(id)) throw new Error('Duplicate 35mm asset across categories; review required');
        if (urls.has(url)) throw new Error('Duplicate 35mm canonical URL');
        ids.add(id); urls.add(url); items.push({id, url, category, playbackId: record.atdId, title: record.title, listing: record});
      }
      manifest.push({page, count: payload.records.length});
    }
    if (local.size !== total) throw new Error('Incomplete 35mm category');
    groups.push({category, origin, total, pages, manifest}); report(category, total, pages);
  }
  return {providerId: '35mm', scope: categories, complete: true, checkedAt: new Date().toISOString(), expectedTotal: items.length, groups, items};
}
const language = value => ({pl: 'Polish', pol: 'Polish', en: 'English', eng: 'English'})[value?.toLowerCase()] || value;
const labels = value => Array.isArray(value) ? [...new Set(value.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()))] : [];
export function parseDetails(payload, item, checkedAt, metadata = null) {
  const c = content(payload);
  if (!['asset', 'series'].includes(c.alias) || String(c.favoriteModel?.id) !== item.id || sourceUrl(c.url) !== item.url || categoryOf(c.url) !== item.category || c.atdId !== item.playbackId) throw new Error('35mm detail identity mismatch');
  if (c.isSeries || c.isPackage || c.recordType !== 'Video' || c.isFonoteka) return {excluded: {id: item.id, title: c.title, url: item.url, reason: 'Not a standalone video asset', isSeries: c.isSeries, isPackage: c.isPackage, recordType: c.recordType}};
  if (c.alias !== 'asset') throw new Error('Invalid standalone 35mm asset type');
  const genres = labels(c.genre), audio = labels(c.language?.sound?.map(x => language(x.shortName))), subtitles = labels(c.language?.subtitle?.map(x => language(x.shortName)));
  const cast = c.cast || [];
  let title = c.title?.trim(), titleEvidence = null;
  if (!title && metadata) {
    const canonical = metadata.seo?.metaData?.find(x => x.property === 'og:url')?.content;
    if (!canonical || sourceUrl(canonical) !== item.url) throw new Error('35mm title metadata identity mismatch');
    title = metadata.seo?.metaTitle?.trim();
    titleEvidence = {source: 'official SEO metadata', canonical, title};
  }
  return {providerId: '35mm', providerMovieId: item.id, title, year: String(c.year ?? '').trim() ? Number(c.year) : null,
    director: labels(cast.filter(x => x.roleName === 'Director').flatMap(x => x.persons || [])).join(', ') || null,
    country: c.country || null, cast: labels(cast.filter(x => x.isCast).flatMap(x => (x.castItems || []).map(x => x.person))).join(', ') || null,
    genres: genres.length ? genres : null, spokenLanguages: audio.length ? audio : null, subtitles: subtitles.join(', ') || null,
    runtimeMinutes: c.duration || null, durationSeconds: null, description: c.description || c.lead || null, posterUrl: c.image?.url || null,
    sourceUrl: item.url, watchUrl: item.url, checkedAt, detailsStatus: 'ok', offers: [],
    rawSource: {content: c, category: item.category, titleEvidence, availability: 'country-specific playback unverified'}};
}
