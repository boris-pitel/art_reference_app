import { searchText, compareMovies, countryName, movieGenres, genreName, directorKey, directorIndex, displayDirectors, matchesDirector, actorIndex, displayActors, matchesActor } from './catalogue.js';
const $ = id => document.getElementById(id);
document.querySelector('.tools').insertBefore($('director-filter').content.cloneNode(true),$('provider').parentElement);
let directors = [], directorLabels = new Map(), actors = [], actorLabels = new Map();
document.querySelector('.tools').insertBefore($('actor-filter').content.cloneNode(true),$('provider').parentElement);
let watchlist = new Set(), watchBusy = new Set();
let catalogue = [], detailRequest = 0, visibleLimit = 48, openMovieId = null;
const controls = ['search','director','actor','list','provider','type','genre','country','year','sort'];
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function safeUrl(value) { try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function image(url, title) {
  const wrap = el('div',null,'art');
  const fallback = el('span',title,'placeholder'); fallback.setAttribute('aria-hidden','true'); wrap.append(fallback);
  if (safeUrl(url)) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.onload = () => { fallback.hidden = true; }; img.onerror = () => { fallback.hidden = false; img.remove(); }; img.src = safeUrl(url); wrap.append(img); }
  return wrap;
}
function option(select, value, label = value) { const node = el('option',label); node.value = value; select.append(node); }
async function json(url) { const response = await fetch(url); if (!response.ok) throw new Error('The catalogue could not be loaded.'); return response.json(); }
async function load() {
  $('error').hidden = true;
  $('results').textContent = 'Loading your collection…';
  try {
    const [data,saved] = await Promise.all([json('/api/catalogue'),json('/api/watchlist')]); catalogue = data.movies;
    watchlist = new Set(saved.items.map(item=>item.movie_id));
    directorLabels = directorIndex(catalogue);
    actorLabels = actorIndex(catalogue); actors = [...actorLabels.values()].sort((a,b)=>a.localeCompare(b));
    directors = [...directorLabels.values()].sort((a,b)=>a.localeCompare(b));
    catalogue.forEach(movie=>{ movie.search_text = searchText([movie.search_text || searchText(movie),movieGenres(movie),displayDirectors(movie,directorLabels),displayActors(movie,actorLabels)]); });
    for (const id of ['provider','genre','country','year']) $(id).length = 1;
    data.providers.forEach(p => option($('provider'),p.id,p.name));
    [...new Set(catalogue.flatMap(movieGenres))].sort((a,b)=>a.localeCompare(b)).forEach(g=>option($('genre'),g));
    option($('genre'),'unknown','Unknown / not listed');
    [...new Set(catalogue.map(m => countryName(m.country)).filter(c=>c!=='unknown'))].sort().forEach(c => option($('country'),c));
    option($('country'),'unknown');
    [...new Set(catalogue.map(m => m.year).filter(Boolean))].sort((a,b) => b-a).forEach(y => option($('year'),String(y)));
    $('collection-count').textContent = catalogue.length;
    const params = new URLSearchParams(location.search);
    controls.forEach(id => { if (params.has(id)) $(id).value = id === 'genre' && params.get(id) !== 'unknown' ? genreName(params.get(id)) : params.get(id); });
    if (!$('sort').value) $('sort').value = 'title';
    render();
    if (/^\d+$/.test(params.get('movie') || '')) showDetails(Number(params.get('movie')));
  } catch (error) { $('error').hidden = false; $('error-message').textContent = error.message; $('results').textContent = 'Collection unavailable'; }
}
function render(more = false) {
  if (more !== true) visibleLimit = 48;
  const query = searchText($('search').value.trim());
  const director = searchText($('director').value.trim());
  const actor = $('actor').value.trim();
  const rows = catalogue.filter(m => (!actor || matchesActor(m,actor,actorLabels)) && (!$('list').value || watchlist.has(m.id)) && (!query || (m.search_text || searchText(m)).includes(query)) && (!director || matchesDirector(m,director,directorLabels)) && (!$('provider').value || m.providers.some(p => p.id === $('provider').value)) && (!$('type').value || (m.content_type || 'film') === $('type').value) && (!$('genre').value || ($('genre').value === 'unknown' ? !movieGenres(m).length : movieGenres(m).includes($('genre').value))) && (!$('country').value || countryName(m.country) === $('country').value) && (!$('year').value || String(m.year) === $('year').value));
  rows.sort((a,b) => compareMovies(a,b,$('sort').value));
  $('results').textContent = `${rows.length} ${rows.length === 1 ? 'title' : 'titles'}${rows.length !== catalogue.length ? ` of ${catalogue.length}` : ' in the collection'}`;
  $('provider-label').textContent = '/ ' + ($('provider').selectedOptions[0]?.textContent || 'All providers');
  $('reset').hidden = !$('list').value && !query && !director && !actor && !$('provider').value && !$('type').value && !$('genre').value && !$('country').value && !$('year').value && $('sort').value === 'title';
  $('list').options[1].textContent = `To Watch (${watchlist.size})`;
  $('empty').querySelector('h3').textContent = $('list').value && !watchlist.size ? 'Your To Watch list is empty' : 'No titles found';
  $('empty').querySelector('p').textContent = $('list').value && !watchlist.size ? 'Choose All titles and add something you want to watch.' : 'Try another title or change your filters.';
  $('empty').hidden = rows.length !== 0; $('grid').replaceChildren();
  for (const movie of rows.slice(0, visibleLimit)) {
    const card = el('button',null,'card'); card.type = 'button'; card.setAttribute('aria-label',`View ${movie.title}`);
    const art = image(movie.poster_url,movie.title); art.append(el('span',movie.providers.map(p => p.name).join(' · '),'badge'));
    card.append(art,el('h3',movie.title),el('div',[movie.content_type === 'series' ? 'Series' : 'Film',movie.year,countryName(movie.country)].filter(Boolean).join(' · '),'card-meta'),el('p',displayDirectors(movie,directorLabels).join(', ') || 'Director not listed','card-director'));
    card.append(el('p',`Genre: ${movieGenres(movie).join(' · ') || 'Not listed'}`,'card-genres'));
    card.append(el('span','View full details ↗','view-details'));
    card.onclick = () => showDetails(movie.id); const item = el('div',null,'catalogue-item'); item.append(card,watchButton(movie)); $('grid').append(item);
  }
  $('load-more').hidden = rows.length <= visibleLimit;
  $('load-more').textContent = `Show more titles (${Math.min(visibleLimit,rows.length)} of ${rows.length})`;
  const params = new URLSearchParams(); controls.forEach(id => { if ($(id).value && !(id === 'sort' && $(id).value === 'title')) params.set(id,$(id).value); });
  if (openMovieId != null) params.set('movie',String(openMovieId));
  history.replaceState(null,'',location.pathname + (params.size ? '?' + params : ''));
}
function reset() { document.querySelectorAll('[role=listbox]').forEach(n=>n.hidden=true); document.querySelectorAll('[role=combobox]').forEach(n=>{n.setAttribute('aria-expanded','false');n.removeAttribute('aria-activedescendant');}); controls.forEach(id => $(id).value = id === 'sort' ? 'title' : ''); render(); }
async function showDetails(id) {
  openMovieId = id;
  const cardUrl = new URL(location.href); cardUrl.searchParams.set('movie',String(id));
  history.replaceState(null,'',cardUrl.pathname + cardUrl.search);
  const request = ++detailRequest;
  $('detail-content').replaceChildren(el('p','Loading movie details…','detail-loading'));
  if (!$('details').open) $('details').showModal();
  try {
    const movie = await json(`/api/movies/${id}`);
    if (request !== detailRequest || !$('details').open) return;
    const hero = image(movie.poster_url,movie.title); hero.className = 'detail-hero';
    const body = el('div',null,'detail-body');
    const title = el('h2',movie.title); title.id = 'detail-title';
    const seconds = movie.duration_seconds;
    const runtime = seconds ? [seconds >= 60 ? `${Math.floor(seconds / 60)} min` : null, seconds % 60 ? `${seconds % 60} sec` : null].filter(Boolean).join(' ') : movie.runtime_minutes ? movie.runtime_minutes + ' min' : null;
    body.append(el('p','FULL MOVIE DETAILS','detail-kicker'),title,el('div',[movie.content_type === 'series' ? 'Series' : 'Film',movie.year,countryName(movie.country),movie.season_count ? `${movie.season_count} ${movie.season_count === 1 ? 'season' : 'seasons'}` : null,runtime].filter(Boolean).join(' · '),'detail-meta'));
    body.append(watchButton(movie));
    const facts = el('dl');
    const genres = movieGenres(movie);
    const languages = JSON.parse(movie.spoken_languages_json || '[]');
    for (const [label,value] of [['Type',movie.content_type === 'series' ? 'Series' : 'Film'],['Year',movie.year || 'Not listed'],['Production country',countryName(movie.country)],['Runtime',runtime || 'Not listed'],['Seasons',movie.season_count],['Director',displayDirectors(movie,directorLabels).join(', ') || 'Not listed'],['Genres',genres.join(', ') || 'Not listed'],['Cast',displayActors(movie,actorLabels).join(', ') || 'Not listed'],['Spoken languages',languages.join(', ')],['Subtitles',movie.subtitles],['Language / subtitles',movie.language_subtitles]]) if (value) facts.append(el('dt',label),el('dd',value));
    body.append(el('p',movie.description || 'A description is not available for this film.','description'),facts);
    for (const plot of movie.extendedPlots || []) {
      const expanded = el('details',null,'extended-plot'); expanded.append(el('summary','Extended plot — may contain spoilers'),el('p',plot.plot,'description'));
      const credit = el('p',null,'plot-credit'), omdb = plot.source === 'omdb';
      const source = el('a',omdb ? 'OMDb' : 'official source'); source.href = safeUrl(plot.source_url) || 'https://www.omdbapi.com/'; source.target = '_blank'; source.rel = 'noopener noreferrer';
      credit.append(omdb ? 'Plot from ' : 'Summary based on ',source);
      if (omdb) { const license = el('a','CC BY-NC 4.0'); license.href = 'https://creativecommons.org/licenses/by-nc/4.0/'; license.target = '_blank'; license.rel = 'noopener noreferrer'; credit.append(' · ',license); }
      credit.append(` · Retrieved ${new Date(plot.checked_at).toLocaleDateString()}`); expanded.append(credit); body.append(expanded);
    }
    const permalink = el('a','Link to this details card ↗','details-permalink'); permalink.href = cardUrl.pathname + cardUrl.search; body.append(permalink);
    for (const listing of movie.listings) {
      const box = el('div',null,'watch-box'); const info = el('div');
      const catalogueOnly = listing.details_status?.startsWith('catalogue_only');
      info.append(el('strong',listing.name),el('p',catalogueOnly ? 'Listed in the catalogue; the film detail page is unavailable. Search the provider for access.' : listing.details_status === 'upcoming' ? 'Coming soon in the US. Not currently available through the subscription catalogue.' : listing.details_status === 'no_current_subscription_offer' ? 'No current US subscription offer was confirmed in this catalogue snapshot.' : listing.offers.length ? listing.offers.map(o => `${o.country_code} · ${o.access_type}`).join(' / ') : 'Regional availability has not been verified.'));
      info.append(el('p',`Catalogue checked: ${listing.checked_at ? new Date(listing.checked_at).toLocaleDateString() : 'Not listed'}`));
      if (listing.offers.length) info.append(el('p',`Availability snapshot: ${new Date(listing.checked_at).toLocaleDateString()}. Check the provider for current access.`));
      box.append(info);
      const url = safeUrl(listing.watch_url);
      if (url) { const link = el('a',`${catalogueOnly ? 'Find' : 'View'} on ${listing.name} ↗`,'watch-link'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; box.append(link); }
      body.append(box);
    }
    $('detail-content').replaceChildren(hero,body);
  } catch (error) { if (request === detailRequest) $('detail-content').replaceChildren(el('p',error.message,'detail-error')); }
}
$('close').onclick = () => $('details').close();
$('details').addEventListener('close',()=>{ openMovieId = null; ++detailRequest; const url = new URL(location.href); url.searchParams.delete('movie'); history.replaceState(null,'',url.pathname + url.search); });
$('details').addEventListener('click',event => { if (event.target === $('details')) { const box = $('details').getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('details').close(); } });
controls.forEach(id => $(id).addEventListener(['search','director','actor'].includes(id) ? 'input' : 'change',render));
$('reset').onclick = reset; $('empty-reset').onclick = reset; $('retry').onclick = load;
$('load-more').onclick = () => { visibleLimit += 48; render(true); };
load();


function setupPeopleHints(field,getNames) {
 let hintIndex=-1;
 const input=$(field),list=$(field+'-hints');
 function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');hintIndex=-1;}
 function show(){
  const query=searchText(input.value.trim());close();list.replaceChildren();if(!query||!directorKey(query))return;
  const matches=getNames().filter(name=>searchText(name).includes(query)||directorKey(name).includes(directorKey(query))).sort((a,b)=>Number(!searchText(a).startsWith(query))-Number(!searchText(b).startsWith(query))||a.localeCompare(b)).slice(0,8);
  matches.forEach((name,index)=>{
   const item=el('span',name,'director-hint');item.id=field+'-hint-'+index;item.setAttribute('role','option');item.setAttribute('aria-selected','false');
   item.onmousedown=event=>event.preventDefault();item.onclick=()=>{input.value=name;close();render();input.focus();close();};list.append(item);
  });
  list.hidden=!matches.length;input.setAttribute('aria-expanded',String(!!matches.length));
 }
 input.addEventListener('input',show);input.addEventListener('focus',show);input.addEventListener('blur',close);
 input.addEventListener('keydown',event=>{
  if(event.key==='Escape'){if(!list.hidden){event.preventDefault();event.stopPropagation();close();}return;}
  if(['ArrowDown','ArrowUp'].includes(event.key)){
   event.preventDefault();if(list.hidden)show();const items=[...list.children];if(!items.length)return;
   hintIndex=(hintIndex+(event.key==='ArrowDown'?1:hintIndex<0?0:-1)+items.length)%items.length;
   items.forEach((item,index)=>item.setAttribute('aria-selected',String(index===hintIndex)));input.setAttribute('aria-activedescendant',items[hintIndex].id);
  }else if(event.key==='Enter'&&!list.hidden&&hintIndex>=0){event.preventDefault();list.children[hintIndex].click();}
 });
}
setupPeopleHints('director',()=>directors);
setupPeopleHints('actor',()=>actors);

function watchButton(movie) {
  const button = el('button',null,'watchlist-button'); button.type = 'button';
  button.dataset.movieId = movie.id;
  button.dataset.movieTitle = movie.title;
  updateWatchButton(button);
  button.onclick = () => toggleWatch(movie.id,movie.title);
  return button;
}
function updateWatchButton(button) {
  const id = Number(button.dataset.movieId), saved = watchlist.has(id);
  button.textContent = saved ? '✓ To Watch · Remove' : '+ To Watch';
  button.setAttribute('aria-pressed',String(saved));
  button.setAttribute('aria-label',(saved ? 'Remove ' : 'Add ') + button.dataset.movieTitle + (saved ? ' from To Watch' : ' to To Watch'));
  button.disabled = watchBusy.has(id);
}
async function toggleWatch(id,title) {
  if (watchBusy.has(id)) return;
  watchBusy.add(id);
  document.querySelectorAll('.watchlist-button').forEach(updateWatchButton);
  try {
    const saved = !watchlist.has(id);
    const response = await fetch('/api/watchlist/' + id,{method:saved?'PUT':'DELETE',headers:{'Content-Type':'application/json'}});
    if (!response.ok) throw new Error('Could not update To Watch. Please try again.');
    if (saved) watchlist.add(id); else watchlist.delete(id);
    $('watch-status').textContent = title + (saved ? ' added to To Watch.' : ' removed from To Watch.');
    $('watch-status').hidden = false;
    render(true);
  } catch(error) { $('watch-status').textContent = error.message; $('watch-status').hidden = false; }
  finally { watchBusy.delete(id); document.querySelectorAll('.watchlist-button').forEach(updateWatchButton); }
}
