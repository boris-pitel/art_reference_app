import { readFile, writeFile, rename } from 'node:fs/promises';

const page = new URL('../public/classical.html', import.meta.url);
const archive = 'https://www.chambermusicsociety.org';
const cliburn = 'https://cliburn.org';
const frankfurt = 'https://www.hr-sinfonieorchester.de';

async function load(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response.text();
}

function clean(value) {
  const entities = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>' };
  return value.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, key) => {
    if (key[0] !== '#') return entities[key] ?? entity;
    const number = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return number <= 0x10ffff ? String.fromCodePoint(number) : entity;
  }).replace(/\s+/g, ' ').trim();
}

function category(title, keywords, fallback) {
  const tags = new Set(keywords.map(keyword => keyword.value));
  if (/\bfortepiano\b/i.test(title) && /\bviolin\b/i.test(title)) return 'violin-fortepiano';
  if (tags.has('Quartet') || /\bquartet\b/i.test(title)) return 'quartets';
  if (tags.has('Trio') || /\btrio\b/i.test(title)) return 'trios';
  if (/\b(piano concerto|klavierkonzert)\b/i.test(title)) return 'piano-concertos';
  if (/\b(symphony|sinfonie|symphonie)\b/i.test(title)) return 'symphonies';
  if (/\b(violinkonzert|violin concerto|solo violin|violin sonata)\b/i.test(title)) return 'violin';
  if (tags.has('Solo') && tags.has('Piano')) return 'solo-piano';
  return fallback;
}

function chamberMusic(feed) {
  return JSON.parse(feed).filter(item =>
    item.type === 'video' && item.video_id && item.show_in_archive_filter &&
    item.is_paid === false && !item.on_demand_end_date &&
    item.performance_type === 'Concert' && item.title && item.url?.startsWith('/cms-on-screen/digital-archive/')
  ).map(item => {
    const title = clean(item.title);
    const keywords = item.keywords ?? [];
    return {
      title, url: archive + item.url, source: 'Chamber Music Society',
      category: category(title, keywords, 'chamber'),
      detail: keywords.filter(tag => tag.type === 'Ensemble').map(tag => tag.value).join(' · '),
      search: keywords.map(tag => tag.value).join(' '),
    };
  });
}

function pianoLibrary(html) {
  const records = [];
  for (const [, block] of html.matchAll(/<script type="application\/ld\+json">\s*(.*?)\s*<\/script>/gs)) {
    const list = JSON.parse(block);
    if (list['@type'] !== 'ItemList') continue;
    for (const entry of list.itemListElement) {
      if (entry['@type'] !== 'VideoObject' || !entry.url?.startsWith('/cliburn-artists/performance-library/') || !entry.name) continue;
      const title = clean(entry.name);
      records.push({
        title, url: cliburn + entry.url, source: 'The Cliburn',
        category: category(title, [], 'solo-piano'),
      });
    }
  }
  return records;
}

function orchestraLibrary(html) {
  const records = [];
  const cards = /<a\s+href="(https:\/\/www\.hr-sinfonieorchester\.de\/media\/videos\/[^"]+\.html)"[^>]*>\s*<h3[^>]*>\s*<span[^>]*>(.*?)<\/span>\s*<span[^>]*>(.*?)<\/span>/gs;
  for (const [, url, performer, work] of html.matchAll(cards)) {
    const title = clean(work);
    if (!title.includes(':')) continue;
    records.push({
      title, url, source: 'Frankfurt Radio Symphony', detail: clean(performer),
      category: category(title, [], 'orchestra'),
      search: title.replace(/\b(Sinfonie|Symphonie)\b/gi, 'symphony')
        .replace(/\bKlavierkonzert\b/gi, 'piano concerto').replace(/\bViolinkonzert\b/gi, 'violin concerto'),
    });
  }
  return records;
}

const sources = [
  ['https://dbdfycagp4dor.cloudfront.net/digital-feed/5/live?pageID=0', chamberMusic],
  [cliburn + '/cliburn-artists/performance-library', pianoLibrary],
  [frankfurt + '/media/videos/konzert-video-archiv/index.html', orchestraLibrary],
];
const batches = await Promise.all(sources.map(async ([url, parse]) => {
  const records = parse(await load(url));
  if (!records.length) throw new Error(`No performances found at ${url}`);
  return records;
}));
const records = [...new Map(batches.flat().map(record => [record.url, record])).values()]
  .sort((a, b) => a.title.localeCompare(b.title, 'en') || a.url.localeCompare(b.url, 'en'));
const snapshot = records.map(record => JSON.stringify(record).replaceAll('<', '\\u003c')).join(',\n');
const original = await readFile(page, 'utf8');
const marker = /(<script id="classical-import" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!marker.test(original)) throw new Error('Missing catalog snapshot marker');
const temporary = new URL('classical.html.tmp', page);
await writeFile(temporary, original.replace(marker, (_, open, close) => `${open}\n[\n${snapshot}\n]\n${close}`));
await rename(temporary, page);
console.log(`Imported ${records.length} links from ${batches.length} archives.`);
