export function decode(value = '') {
  return value.replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)))
    .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
    .replace(/&(quot|apos|lt|gt|nbsp|amp);/g,(_,n)=>({quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' ',amp:'&'}[n]));
}
const plain = text => decode(text.replace(/<[^>]*>/g,'')).trim();
const meta = (html,name) => decode(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content="([\\s\\S]*?)"`,'i').exec(html)?.[1] || '').trim();
export function validateSnapshot(snapshot) {
  if (snapshot?.providerId !== 'kino' || !Array.isArray(snapshot.pages) || !snapshot.pages.length || !Number.isFinite(Date.parse(snapshot.collectedAt))) throw new Error('Invalid Kino browser snapshot');
  if (Date.now() - Date.parse(snapshot.collectedAt) > 86400000) throw new Error('Browser snapshot is older than 24 hours; refresh in browser');
  const items = [], ids = new Set();
  for (const [index,page] of snapshot.pages.entries()) {
    const url = new URL(page.url);
    if (url.hostname !== 'kinofilmcollection.com' || !/^\/search\/?$/.test(url.pathname) || Number(url.searchParams.get('page') || 1) !== index+1) throw new Error('Missing or out-of-order catalogue page');
    if (!Array.isArray(page.items) || !page.items.length || !Array.isArray(page.pagination)) throw new Error('Empty or malformed catalogue page');
    const next = page.pagination.find(p=>p.text === '»');
    if (index < snapshot.pages.length-1) {
      if (!next || next.url !== snapshot.pages[index+1].url) throw new Error('Catalogue pagination chain is incomplete');
    } else if (next) throw new Error('Catalogue has more pages; export is incomplete');
    for (const item of page.items) {
      const watch = new URL(item.watchUrl);
      if (!item.title || !item.summary || watch.protocol !== 'https:' || watch.hostname !== 'watch.kinofilmcollection.com' || watch.pathname === '/browse') throw new Error('Invalid movie card');
      if (ids.has(watch.href)) throw new Error('Duplicate Kino watch URL');
      ids.add(watch.href); items.push({...item,sourceUrl:page.url});
    }
  }
  return items;
}
export function parseDetails(html, item, finalUrl, checkedAt) {
  if (new URL(finalUrl).hostname !== 'watch.kinofilmcollection.com' || /\/(browse|login|checkout)(\/|$)/.test(new URL(finalUrl).pathname)) throw new Error('Film redirected away from its detail page');
  const description = meta(html,'description');
  const canonical = meta(html,'og:url');
  if (!description || !canonical || new URL(canonical).pathname.replace(/\/$/,'') !== new URL(item.watchUrl).pathname.replace(/\/$/,'')) throw new Error('Missing or mismatched movie page');
  const header = description.split(/\r?\n/)[0];
  const pieces = header.split('•').map(s=>s.trim());
  const yearIndex = pieces.findIndex(s=>/^\d{4}$/.test(s));
  const genre = yearIndex > 1 ? pieces.slice(1,yearIndex) : [];
  const language = yearIndex >= 0 ? pieces.slice(yearIndex+2).filter(s=>!/mature content/i.test(s)).join(' • ') : null;
  const cards = [...html.matchAll(/data-item-id="(\d+)"([\s\S]*?)(?=data-item-id="|$)/g)];
  const candidates = cards.map(match=>{
    const fragment=match[2];
    const title=plain(/<strong[^>]*>([\s\S]*?)<\/strong>/.exec(fragment)?.[1] || '');
    const duration=/class="duration-container[^"]*"[^>]*>\s*([\d:]+)\s*</.exec(fragment)?.[1];
    return {id:match[1],title,duration};
  });
  const normalize = value => value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const main = candidates.filter(card=>normalize(card.title) === normalize(item.title));
  let seconds = null;
  if (main.length === 1 && main[0].duration) seconds=main[0].duration.split(':').reduce((sum,n)=>sum*60+Number(n),0);
  // Single-video pages may not expose cards. Keep exact duration unknown in that case.
  return {
    providerId:'kino',providerMovieId:new URL(item.watchUrl).pathname.replace(/^\/+|\/+$/g,''),
    title:item.title, year:yearIndex>=0 ? Number(pieces[yearIndex]) : null,
    director:/^Directed by\s+(.+)/i.exec(pieces[0])?.[1] || null,
    country:yearIndex>=0 ? pieces[yearIndex+1] || null : null,
    cast:/^(?:Starring|Featuring)\s*:?\s*(.+)$/im.exec(description)?.[1]?.trim() || null,
    genres:genre.length ? genre : null,spokenLanguages:null,languageSubtitles:language || null,
    subtitles:language && /English (?:subtitles|subs|intertitles)/i.test(language) ? 'English' : null,
    durationSeconds:seconds || null,runtimeMinutes:seconds ? Math.max(1,Math.round(seconds/60)) : null,
    description,posterUrl:meta(html,'og:image') || item.posterUrl || null,
    watchUrl:canonical,sourceUrl:canonical,checkedAt,detailsStatus:'ok',offers:[],
    rawSource:{catalogue:item,header,mainVideo:main.length===1 ? main[0] : null}
  };
}
