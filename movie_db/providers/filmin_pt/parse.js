export const host = 'https://www.filmin.pt';
export const scope = ['filmes', 'curtas'];
export function sourceUrl(value) {
  const u = new URL(value);
  if (u.origin !== host || !/^\/(filme|curta)\/[^/]+$/.test(u.pathname) || u.search || u.hash) throw new Error('Invalid Filmin Portugal movie URL');
  return u.href;
}
export function inventory(payload) {
  if (payload?.providerId !== 'filmin_pt' || payload.complete !== true || JSON.stringify(payload.scope) !== JSON.stringify(scope) || payload.groups?.length !== 2) throw new Error('Incomplete Filmin discovery');
  const seen = new Set(), rows = [];
  for (const [index, kind] of ['filme', 'curta'].entries()) {
    const group = payload.groups[index];
    if (group.kind !== kind || !Number.isInteger(group.total) || group.total < 1 || group.items?.length !== group.total) throw new Error('Filmin discovery count mismatch');
    for (const item of group.items) {
      const url = sourceUrl(item.url);
      if (!new URL(url).pathname.startsWith('/' + kind + '/') || !item.title?.trim() || seen.has(url)) throw new Error('Duplicate or out-of-scope Filmin listing');
      seen.add(url); rows.push(item);
    }
  }
  return rows;
}
const key = text => text.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();
const countries = new Map(), languages = new Map();
for (const [type, map] of [['region', countries], ['language', languages]]) {
  const pt = new Intl.DisplayNames(['pt-PT'], {type}), en = new Intl.DisplayNames(['en'], {type});
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b), input = type === 'language' ? code.toLowerCase() : code;
    const label = pt.of(input), english = en.of(input);
    if (label && english && label.toLowerCase() !== input.toLowerCase() && english.toLowerCase() !== input.toLowerCase()) map.set(key(label), english);
  }
}
for (const [pt, en] of Object.entries({'Alemanha Oriental':'East Germany','União Soviética':'Soviet Union','URSS':'Soviet Union','Jugoslávia':'Yugoslavia','Checoslováquia':'Czechoslovakia','Palestina':'Palestine'})) countries.set(key(pt), en);
for (const [pt, en] of Object.entries({'Tcheco':'Czech','Checo':'Czech','Mandarim':'Mandarin','Cantonês':'Cantonese','Sem diálogos':'No dialogue'})) languages.set(key(pt), en);
export const countryLabel = label => countries.get(key(label)) || label.trim();
export const languageLabel = label => { const value = label.replace(/\s*\((?:Original|Dobrada|Dobrado)\)\s*/gi, '').trim(); return languages.get(key(value)) || value; };
function production(text) {
  const m = /\b((?:18|19|20|21)\d{2})\s*[·•]\s*(?:(\d+)h)?\s*(?:(\d+)min)?/.exec(text || '');
  return {year: m ? Number(m[1]) : null, minutes: m && (m[2] || m[3]) ? Number(m[2] || 0) * 60 + Number(m[3] || 0) : null};
}
export function normalizeSnapshot(item, snapshot, fallbackEvidence = null) {
  const url = sourceUrl(item.url), stamp = snapshot?.checkedAt || fallbackEvidence?.checkedAt;
  if (snapshot && (snapshot.canonical !== url || snapshot.item?.url !== url || !snapshot.title?.trim() || !snapshot.details)) throw new Error('Filmin detail identity/content mismatch');
  if (!snapshot && !fallbackEvidence) throw new Error('Missing Filmin detail evidence');
  const facts = {}, lists = snapshot?.lists || [];
  for (const line of lists) { const match = /^(Realização|Elenco|País|Países|Género|Géneros|Título original)\s*:\s*([\s\S]*)$/.exec(line); if (match) facts[match[1]] = match[2].trim(); }
  const audio = lists.find(x => /^Áudio\b/.test(x));
  const audioText = audio ? /^Áudio\s*\n([\s\S]*?)(?:\nLegendas\b|$)/.exec(audio)?.[1]?.trim() : null;
  const subtitles = audio ? /\nLegendas\s*\n([\s\S]*)/.exec(audio)?.[1]?.trim() : null;
  const values = text => text ? [...new Set(text.split(/\s*[,\n]\s*/).filter(Boolean))] : [];
  const productionInfo = production(snapshot?.hero || item.summary), country = facts.País || facts.Países;
  const genres = values(facts.Género || facts.Géneros), spoken = values(audioText).map(languageLabel);
  const catalogueDescription = item.summary?.split(/\n\s*\n/).slice(1).join('\n\n') || null;
  const description = (snapshot?.sourceMethod === 'public_indexed_page' ? null : snapshot?.details?.replace(/^Sinopse\s*\n/, '').split(/\n(?:Prémios e nomeações|Temas|Realização e elenco|Áudio e legendas|Mais informação)\n/)[0]?.trim()) || catalogueDescription;
  return {providerId: 'filmin_pt', providerMovieId: new URL(url).pathname.slice(1), title: snapshot?.title || item.title,
    year: productionInfo.year, director: facts.Realização || item.director || null, country: country ? values(country).map(countryLabel).join(' / ') : null,
    cast: facts.Elenco || null, genres: genres.length ? genres : null, spokenLanguages: spoken.length ? spoken : null,
    subtitles: subtitles ? values(subtitles).map(languageLabel).join(', ') : null, runtimeMinutes: productionInfo.minutes, durationSeconds: null,
    description, posterUrl: item.posterUrl || null, watchUrl: url, sourceUrl: url, checkedAt: stamp,
    detailsStatus: !snapshot ? 'catalogue_only' : snapshot.sourceMethod === 'public_indexed_page' ? 'indexed_details' : snapshot.fullRendered ? 'ok' : 'basic_html', offers: [],
    rawSource: {catalogue: item, snapshot, fallbackEvidence, facts, availability: 'Portugal catalogue; country-specific playback unverified'}};
}
