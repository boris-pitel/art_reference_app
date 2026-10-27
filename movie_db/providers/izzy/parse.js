import {parseHtml, all, first, text, hasClass} from '../dafilms/html.js';
export const host = 'https://streamisrael.tv';
export const scope = ['FEATURE FILMS', 'DOCUMENTARY FILMS', 'ISRAELI SHORT FILMS'];
export function sourceUrl(value, base = host) {
  const url = new URL(value, base);
  if (url.origin !== host || url.protocol !== 'https:') throw new Error('Unexpected IZZY source host');
  return url.href;
}
export function seconds(value) { return /^\d+:\d{2}(?::\d{2})?$/.test(value) ? value.split(':').reduce((n, v) => n * 60 + Number(v), 0) : null; }
export function listPage(html, url) {
  const doc = parseHtml(html), cards = all(doc, n => n.attrs['data-card']);
  if (!cards.length) throw new Error('Empty IZZY catalogue page');
  let total = null;
  const items = cards.map(card => {
    const a = card.attrs, id = a['data-catalog--card-analytics-content-id-value'], type = a['data-catalog--card-analytics-content-type-value'];
    const count = Number(a['data-catalog--card-analytics-result-set-size-value']);
    total ??= count;
    if (!/^\d+$/.test(id || '') || !['video', 'collection'].includes(type) || a['data-card'] !== `${type}_${id}` || !Number.isInteger(count) || count < 1 || total !== count) throw new Error('Invalid IZZY catalogue identity/total');
    const title = text(first(card, n => hasClass(n, 'card-title'))), link = first(card, n => n.tag === 'a' && n.attrs.href);
    const target = sourceUrl(link?.attrs.href, url);
    if (!title || !/^\/programs\/[^/]+$/.test(new URL(target).pathname)) throw new Error('Invalid IZZY programme URL/title');
    return {id, type, key: `${type}_${id}`, title, url: target, durationSeconds: seconds(text(first(card, n => hasClass(n, 'badge-item')))), posterUrl: first(card, n => n.tag === 'img')?.attrs.src || null, shortDescription: a['data-short-description'] || null};
  });
  const links = [...new Set(all(doc, n => n.tag === 'turbo-frame' && n.attrs.src?.includes('/catalog/search')).map(n => sourceUrl(n.attrs.src, url)))];
  if (links.length > 1) throw new Error('Ambiguous IZZY pagination');
  return {items, total, next: links[0] || null};
}
export async function traverse(start, get) {
  const items = [], pages = [], ids = new Set(); let url = start, total = null;
  while (url) {
    if (pages.some(p => p.url === url) || pages.length >= 100) throw new Error('Repeated/excessive IZZY pagination');
    const page = listPage(await get(url), url); total ??= page.total;
    if (total !== page.total) throw new Error('IZZY catalogue total changed');
    if (page.items.length !== Math.min(40, total - items.length)) throw new Error('Incomplete IZZY page');
    for (const item of page.items) { if (ids.has(item.key)) throw new Error('Duplicate IZZY listing'); ids.add(item.key); items.push(item); }
    if (page.next) {
      const next = new URL(page.next), current = new URL(url);
      if (next.pathname !== '/catalog/search' || next.searchParams.get('category_id') !== current.searchParams.get('category_id') || Number(next.searchParams.get('page')) !== pages.length + 2) throw new Error('IZZY pagination scope/page mismatch');
    }
    pages.push({url, count: page.items.length}); url = page.next;
  }
  if (items.length !== total) throw new Error('Incomplete IZZY catalogue');
  return {total, pages, items};
}
const nameKey = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function collectionFilm(html, wrapper, globalItems) {
  const doc = parseHtml(html), root = first(doc, n => n.attrs['data-program-id']);
  if (root?.attrs['data-program-id'] !== wrapper.id) throw new Error('IZZY collection identity mismatch');
  const children = new Map(), parts = new Map();
  for (const node of all(doc, n => hasClass(n, 'content-item'))) {
    const title = text(first(node, n => hasClass(n, 'content-item-title')));
    const image = first(node, n => n.tag === 'img')?.attrs.src;
    const id = /\/images\/programs\/(\d+)\//.exec(image || '')?.[1];
    if (id && nameKey(title) === nameKey(wrapper.title)) children.set(id, {title, durationSeconds: seconds(text(first(node, n => hasClass(n, 'badge-item'))))});
    if (id && nameKey(title.replace(/\s*[-–:]?\s*Part\s+\d+\s*$/i, '')) === nameKey(wrapper.title) && /\bPart\s+\d+\s*$/i.test(title)) parts.set(id, title);
  }
  const matches = globalItems.filter(i => i.type === 'video' && children.has(i.id));
  if (matches.length === 0 && children.size === 1) {
    const [id, child] = [...children][0];
    return {...wrapper, id, detailId: wrapper.id, durationSeconds: child.durationSeconds, collectionEvidence: {id: wrapper.id, url: wrapper.url, title: wrapper.title, matchingChildId: id, childTitle: child.title}};
  }
  if (matches.length === 0 && children.size === 0 && parts.size > 1) return {...wrapper, id: wrapper.key, detailId: wrapper.id, multipart: true, durationSeconds: null, collectionEvidence: {id: wrapper.id, parts: [...parts].map(([id, title]) => ({id, title}))}};
  if (matches.length !== 1) return {excluded: {key: wrapper.key, title: wrapper.title, url: wrapper.url, reason: 'Collection without one uniquely matched main film; needs review'}};
  return {...matches[0], categories: wrapper.categories, collectionEvidence: {id: wrapper.id, url: wrapper.url, title: wrapper.title, matchingChildId: matches[0].id}};
}
export async function fetchCatalogue(get, report = () => {}) {
  const filters = parseHtml(await get(host + '/catalog/filters?preview=false'));
  const options = all(filters, n => n.tag === 'ds-select-option');
  const groups = [], merged = new Map();
  for (const label of scope) {
    const found = options.filter(n => n.attrs.label === label);
    if (found.length !== 1 || !/^\d+$/.test(found[0].attrs.name)) throw new Error('Missing/ambiguous IZZY film category');
    const id = found[0].attrs.name, result = await traverse(host + `/catalog/search?format=turbo_stream&category_id=${id}`, get);
    groups.push({label, id, total: result.total, pages: result.pages});
    for (const item of result.items) {
      if (merged.has(item.key)) merged.get(item.key).categories.push(label);
      else merged.set(item.key, {...item, categories: [label]});
    }
    report(label, result.total);
  }
  const candidates = [...merged.values()], wrappers = candidates.filter(i => i.type === 'collection'), videos = new Map(candidates.filter(i => i.type === 'video').map(i => [i.id, i])), excluded = [], resolutions = [];
  let global = null;
  if (wrappers.length) {
    global = await traverse(host + '/catalog/search?format=turbo_stream&search=', get);
    for (const wrapper of wrappers) {
      const result = collectionFilm(await get(wrapper.url + '/collection_homepage?playlist_position=sidebar'), wrapper, global.items);
      if (result.excluded) excluded.push(result.excluded);
      else { resolutions.push({wrapper: wrapper.key, film: result.id}); if (videos.has(result.id)) videos.get(result.id).categories = [...new Set([...videos.get(result.id).categories, ...result.categories])]; else videos.set(result.id, result); }
    }
  }
  return {providerId: 'izzy', scope, complete: true, checkedAt: new Date().toISOString(), sourceListingCount: candidates.length, groups, resolutionInventory: global ? {total: global.total, pages: global.pages} : null, resolutions, excluded, expectedTotal: videos.size, items: [...videos.values()]};
}
function nodeLines(node) {
  function render(n) { if (typeof n === 'string') return n; if (n.tag === 'br') return '\n'; return n.children.map(render).join('') + (['p', 'div', 'h4'].includes(n.tag) ? '\n' : ''); }
  return render(node).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
export function parseDetails(html, item, checkedAt) {
  const doc = parseHtml(html), root = first(doc, n => n.attrs['data-program-id']);
  if (root?.attrs['data-program-id'] !== (item.detailId || item.id)) throw new Error('IZZY film identity mismatch');
  const title = text(first(doc, n => n.tag === 'h1'));
  if (!title || nameKey(title) !== nameKey(item.title)) throw new Error('IZZY film title mismatch');
  const about = first(doc, n => n.attrs.id === 'program_about');
  const descriptionNode = first(about || doc, n => n.attrs['data-program-details-modal-target'] === 'description' || n.attrs['data-area'] === 'about-description');
  if (!descriptionNode) throw new Error('Missing IZZY film description area');
  const description = text(descriptionNode), facts = {};
  for (const line of nodeLines(descriptionNode)) {
    const match = /^(Director(?:s)?|Directed by|Country(?: of (?:Origin|Production))?|Production Country|Language|Release Year|Production Year|Year|Cast|Starring|Genre)\s*:\s*(.+)$/i.exec(line);
    if (match) facts[match[1].toLowerCase()] = match[2].split(/\s*\|\s*/)[0].trim();
  }
  const modal = first(doc, n => n.attrs.id === 'more-details-modal'), display = {};
  for (const node of all(modal || doc, n => n.tag === 'div' && hasClass(n, 'flex') && hasClass(n, 'w-full'))) {
    const children = node.children.filter(n => typeof n !== 'string');
    if (children.length === 2) display[text(children[0])] = text(children[1]);
  }
  const year = facts['release year'] || facts['production year'] || facts.year;
  const duration = seconds(display.Duration || '') || item.durationSeconds;
  const nonFilm = /\b(?:trailer|teaser|showreel|episode\s*\d|ep\.?\s*\d|interview|conversation with|behind the scenes)\b/i.test(title);
  if (nonFilm) return {excluded: {id: item.id, title, url: item.url, reason: 'Explicit episode, trailer or supplementary programme title'}};
  return {providerId: 'izzy', providerMovieId: item.id, title, year: /^\d{4}$/.test(year || '') ? Number(year) : null,
    director: facts.director || facts.directors || facts['directed by'] || null, country: facts.country || facts['country of origin'] || facts['country of production'] || facts['production country'] || null,
    cast: facts.cast || facts.starring || null, genres: facts.genre ? [facts.genre] : null, spokenLanguages: facts.language ? facts.language.split(/\s*,\s*/) : null,
    subtitles: display.Subtitles || null, durationSeconds: item.multipart ? null : duration, runtimeMinutes: !item.multipart && duration ? Math.max(1, Math.round(duration / 60)) : null,
    description: description || item.shortDescription, posterUrl: item.posterUrl || first(doc, n => n.tag === 'img' && n.attrs.src?.includes(`/images/programs/${item.id}/`))?.attrs.src || null,
    watchUrl: item.url, sourceUrl: item.url, checkedAt, detailsStatus: item.multipart ? 'multipart' : 'ok', offers: [],
    rawSource: {catalogue: item, facts, displayed: display, blockedInObservedCountry: root.attrs['data-blocked-in-user-country'], availability: 'country-specific playback unverified; general FAQ excludes Israel'}};
}
