import {normalizeMetadata} from './metadata.js';
const optionalText = ['director', 'country', 'cast', 'languageSubtitles', 'subtitles', 'description', 'detailsStatus'];
function url(value, field) {
  try { if (!['https:', 'http:'].includes(new URL(value).protocol)) throw new Error(); }
  catch { throw new Error(`Invalid ${field}`); }
}
export function validate(records, provider) {
  if (!Array.isArray(records) || records.length === 0) throw new Error('Expected a nonempty movie array');
  const seen = new Set();
  return records.map((input, index) => {
    const row = { ...input };
    function fail(message) { throw new Error(`Record ${index + 1}: ${message}`); }
    if (row.providerId !== provider.id) fail('providerId does not match selected provider');
    if(row.directorScope!=null&&!['work','series_episodes'].includes(row.directorScope))fail('Invalid director credit scope');
    if (row.contentType != null && !['film','series'].includes(row.contentType)) fail('Invalid contentType');
    if (row.seasonCount != null && (!Number.isInteger(row.seasonCount) || row.seasonCount < 1 || row.seasonCount > 1000 || row.contentType !== 'series')) fail('Invalid seasonCount');
    for (const field of ['providerMovieId', 'title', 'watchUrl', 'sourceUrl', 'checkedAt']) {
      if (typeof row[field] !== 'string' || !row[field].trim()) fail(`Missing ${field}`);
      row[field] = row[field].trim();
    }
    if (seen.has(row.providerMovieId)) fail('Duplicate providerMovieId');
    seen.add(row.providerMovieId);
    for (const field of optionalText) {
      if (row[field] != null && typeof row[field] !== 'string') fail(`Invalid ${field}`);
      row[field] = row[field]?.trim() || null;
    }
    if(row.country?.toLowerCase()==='unknown')row.country=null;
    for (const field of ['genres', 'spokenLanguages']) {
      if (row[field] == null) row[field] = null;
      else if (!Array.isArray(row[field]) || row[field].some(value => typeof value !== 'string' || !value.trim())) fail(`Invalid ${field}`);
      else row[field] = [...new Set(row[field].map(value => value.trim()))];
    }
    for (const [field, min, max] of [['year', 1800, 2200], ['runtimeMinutes', 1, 10000], ['durationSeconds', 1, 600000]]) {
      if (row[field] == null || row[field] === '') row[field] = null;
      else {
        row[field] = Number(row[field]);
        if (!Number.isInteger(row[field]) || row[field] < min || row[field] > max) fail(`Invalid ${field}`);
      }
    }
    url(row.watchUrl, 'watchUrl'); url(row.sourceUrl, 'sourceUrl');
    row.posterUrl = row.posterUrl || null;
    if (row.posterUrl) url(row.posterUrl, 'posterUrl');
    if (!/^\d{4}-\d{2}-\d{2}T/.test(row.checkedAt) || !Number.isFinite(Date.parse(row.checkedAt))) fail('Invalid checkedAt');
    if (!Array.isArray(row.offers)) fail('offers must be an array');
    if(row.accessOptions!=null){if(!Array.isArray(row.accessOptions))fail('Invalid accessOptions');const accessSeen=new Set();for(const option of row.accessOptions){if(!/^[A-Z]{2}$/.test(option.countryCode)||!['subscription','channel_subscription','rent','buy','free','ads'].includes(option.accessType)||typeof option.externalProviderId!=='string'||!option.externalProviderId||typeof option.providerName!=='string'||!option.providerName.trim())fail('Invalid access option');url(option.url,'access option URL');const key=[option.countryCode,option.accessType,option.externalProviderId].join(':');if(accessSeen.has(key))fail('Duplicate access option');accessSeen.add(key);}}
    const offers = new Set();
    row.offers = row.offers.map(offer => {
      if (!/^[A-Z]{2}$/.test(offer.countryCode)) fail('Offer needs a two-letter countryCode');
      if (!['subscription', 'rent', 'buy', 'free', 'ads'].includes(offer.accessType)) fail('Invalid accessType');
      url(offer.url, 'offer URL');
      const key = `${offer.countryCode}:${offer.accessType}`;
      if (offers.has(key)) fail('Duplicate offer');
      offers.add(key);
      return { ...offer };
    });
    return normalizeMetadata(row);
  });
}
