import {createViewHistory} from './view-history.js';
import {setupPeopleHints} from './people-hints.js';
import {setupRecentSearches} from './recent-searches.js';
import {styles,selectedStyleDirectors,styleMatcher} from './styles.js';
import {lengthRanges,matchesAccess,matchesTitle,isDocumentary,ratingLabel,movieSpokenLanguages,spokenLanguageLabel} from './catalogue.js';
import {createDetailHistory} from './detail-history.js';
import {trackFrameActivity} from './activity.js';
import {catalogueSection,rememberLibraryParams,restoreLibraryParams} from './library-state.js';
import { usTmdbProviders, providerIds, matchesProviders, searchText, compareMovies, countryName, movieGenres, genreName, directorKey, directorNames, directorIndex, displayDirectors, matchesDirector, actorIndex, displayActors, matchesActor } from './catalogue.js';
import {createRecommendEmail} from './recommend-email.js';
import {critiqueSection} from './critiques.js';
import {setupDirectorCard} from './director-card.js';
// TV browsers (Fire TV Silk, smart TVs) cannot scroll inside a dialog with the remote, so the details card scrolls with the page there.
const tvMode=/AFT|Silk|SMART-?TV|Tizen|Web0S|BRAVIA|CrKey/i.test(navigator.userAgent)||new URLSearchParams(location.search).has('tv');
document.documentElement.classList.toggle('tv-mode',tvMode);
const $ = id => document.getElementById(id);
const recommendEmail = createRecommendEmail({fetcher:(url,options)=>frameFetch(url,options)});
setupDirectorCard({fetcher:url=>frameFetch(url,{}, {background:true})});
const inRecommendationsTab = () => $('list')?.value==='recommendations';
const recentSearches=setupRecentSearches({titleInput:$('search'),intelligentInput:$('isearch'),onTitle:()=>{render();if(smartResults||smartBusy)scheduleIntelligentSearch();},onIntelligent:()=>submitFilmSearch()});
fetch('/api/admin/access',{redirect:'manual'}).then(response=>response.ok?response.json():null).then(data=>{if(data?.canAdmin){$('admin-link').hidden=false;if(data.waitingAccounts)$('admin-link').textContent=`Admin · ${data.waitingAccounts} waiting`;}}).catch(()=>{});
for(const template of ['director-filter','actor-filter','author-filter'])$('more-people').append($(template).content.cloneNode(true));
let directors = [], directorLabels = new Map(), actors = [], actorLabels = new Map();
let providerList=[];
let styleSelection='';
let watchlist = new Set(), watchBusy = new Set(), recommendations=new Set(), recommendationBusy=new Set(), watched=new Set(), watchedBusy=new Set();
let smartResults=null, smartSequence=0, smartBusy=false, smartController=null, smartPhase='idle';
let catalogueTotal=0,styleTotals={},browseSequence=0,browseController=null,browseTimer;
let catalogue = [], detailRequest = 0, visibleLimit = 48, openMovieId = null, similarController=null;
const detailHistory=createDetailHistory();
const controls = ['style','isearch','search','director','actor','author','list','provider','type','genre','country','language','year','sort','access','category','length','series'];
let navigation=null,restoringView=false;
let lastResultQuery='',lastResultTotal=0;
let libraryAccount='',libraryReady=false;
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function safeUrl(value) { try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function accessLabel(option){const labels={subscription:'Subscription',rent:'Rent',buy:'Buy',channel_subscription:'Extra subscription',free:'Free',ads:'Free with ads'};const name=option.providerName||'';return `${option.countryCode} · ${option.accessType==='subscription'&&/^Amazon Prime Video/.test(name)?'Included with Prime':name==='Kanopy'?'Free with a participating library card':labels[option.accessType]||option.accessType} — ${name}`;}
// Members abroad see the ways to watch in their own country. The choice is kept on this device; until one is made it
// is guessed from the device's time zone.
const regionNames={'':'the United States',FR:'France',PT:'Portugal'};
const regionByZone={'Europe/Paris':'FR','Europe/Lisbon':'PT','Atlantic/Madeira':'PT','Atlantic/Azores':'PT'};
function initialRegion(){try{const saved=localStorage.getItem('kl-region');if(saved!==null&&saved in regionNames)return saved;}catch{}try{return regionByZone[Intl.DateTimeFormat().resolvedOptions().timeZone]||'';}catch{return '';}}
$('region').value=initialRegion();
const accessTypeLabels={subscription:'Included with a subscription',channel_subscription:'Extra channel subscription',free:'Free',ads:'Free with ads',rent:'Rent',buy:'Buy'};
function regionalBox(movie,region){
 const name=regionNames[region],found=movie.regionalAccess?.[region],box=el('div',null,'watch-box regional-box'),info=el('div');
 info.append(el('strong','Streaming in '+name));
 if(!found)info.append(el('p','Ways to watch in '+name+' have not been checked for this title yet.','access-summary'));
 else if(!found.options.length)info.append(el('p','Not streaming in '+name+' at the moment.','access-summary'));
 else{const byType=new Map();for(const o of found.options){if(!byType.has(o.accessType))byType.set(o.accessType,[]);byType.get(o.accessType).push(o.providerName);}
  info.append(el('p',[...byType].map(([type,names])=>(accessTypeLabels[type]||type)+' — '+names.join(', ')).join('\n'),'access-summary'));}
 if(found)info.append(el('p','Availability from JustWatch via TMDB, checked '+new Date(found.checkedAt).toLocaleDateString()+'. Check the service for current access.'));
 box.append(info);
 const url=found?.options.length&&safeUrl(found.link);
 if(url){const link=el('a','See options in '+name+' ↗','watch-link');link.href=url;link.target='_blank';link.rel='noopener noreferrer';box.append(link);}
 return box;
}
function image(url, title) {
  const wrap = el('div',null,'art');
  const fallback = el('span',title,'placeholder'); fallback.setAttribute('aria-hidden','true'); wrap.append(fallback);
  if (safeUrl(url)) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.onload = () => { fallback.hidden = true; }; img.onerror = () => { fallback.hidden = false; img.remove(); }; img.src = safeUrl(url); wrap.append(img); }
  return wrap;
}
function option(select, value, label = value) { const node = el('option',label); node.value = value; select.append(node); }
async function frameFetch(url, options, { background = false, read } = {}) {
  const request = async () => {
    // Cloudflare signs users in through a page navigation. Following its redirect in fetch fails across origins.
    let response;
    try {
      response = await fetch(url, {...options, redirect:'manual'});
    } catch (error) {
      if (error.name === 'TypeError') throw new Error('Could not reach Kino Lantern. Check your connection and try again.');
      throw error;
    }
    if (response.type === 'opaqueredirect' || response.status === 401) {
      if(response.status===401){try{const config=await (await fetch('/api/auth/config',{redirect:'manual'})).json();if(config.mode==='frame'){location.assign('/login?next='+encodeURIComponent(location.pathname+location.search));}}catch{}}
      throw new Error('Please reload this page and sign in to Kino Lantern again.');
    }
    if (!read) return response;
    try { return await read(response); }
    catch (error) {
      // The answer started but was cut off on the way; browsers word this as "Failed to fetch" or "network error".
      if (error.name === 'TypeError') throw new Error('The answer from Kino Lantern was interrupted. Please try again.');
      throw error;
    }
  };
  return background ? request() : trackFrameActivity(request);
}
function frameSearchResponse(url, options) {
  return frameFetch(url, options, {read: async response => ({response, data: await response.json()})});
}
async function json(url) { return frameFetch(url,undefined,{read:async response=>{if (!response.ok) { const data=await response.json().catch(()=>({}));throw new Error(data.error || 'The catalogue could not be loaded.'); } return response.json();}}); }
async function refreshAccount(){try{const data=await json('/api/auth/session');recentSearches.setScope(data.user?.email);const email=$('account-email');email.textContent=data.user?.email??'';email.title=email.textContent;email.hidden=!data.user?.email;if(data.mode==='cloudflare')return;$('account-link').hidden=!!data.user;$('account-signout').hidden=!data.user;}catch{}}
$('account-signout').onclick=async()=>{try{await categoryWrite('/api/auth/logout','POST');location.assign('/login');}catch(error){$('account-signout').textContent=error.message;}};
refreshAccount();
async function categoryWrite(url,method,body={}){const response=await frameFetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json();if(response.status===405)throw Error('Kino Lantern needs a server restart to enable Categories. Run restart-frame-categories.cmd as administrator, then refresh this page.');if(!response.ok)throw Error(data.error||'Could not update category.');return data;}
async function refreshCategories(){const data=await json('/api/categories'),select=$('category'),selected=select.value;select.replaceChildren();option(select,'','All');for(const c of data.categories)option(select,String(c.id),`${c.name} (${c.count})`);select.value=selected;if(!select.value)select.value='';return data;}
function categoryButton(movie){const button=el('button','Categories','text-button movie-categories');button.type='button';button.setAttribute('aria-label',`Categories for ${movie.title}`);button.onclick=()=>showCategories({movieId:movie.id,title:movie.title});return button;}
async function showCategories(target=null){
 const dialog=$('categories-dialog'),content=$('categories-content');content.replaceChildren();
 const title=el('h2',target?.movieId?`Categories · ${target.title}`:target?'Add search results to a category':'Your categories');title.id='categories-title';
 const note=el('p',target?.filterQuery?`Add all ${target.total.toLocaleString()} matching titles, including results on later pages. Films already in the category are kept once.`:'Your categories are private to your account and available on all your devices.');
 const status=el('p'),list=el('div'),form=el('form',null,'category-create'),input=el('input'),create=el('button','Create category');status.setAttribute('role','status');input.required=true;input.maxLength=100;input.placeholder='For example: J. Bond movies';input.setAttribute('aria-label','New category name');create.type='submit';form.append(input,create);content.append(title,note,form,status,list);if(!dialog.open)dialog.showModal();
 async function draw(){const data=await json('/api/categories'+(target?.movieId?'?movieId='+target.movieId:''));if(!dialog.open||!content.contains(list))return;list.replaceChildren();if(!data.categories.length)list.append(el('p','Create your first category above.'));
  for(const c of data.categories){const row=el('div',null,'category-row'),name=el('strong',`${c.name} (${c.count})`);row.append(name);
   const button=el('button',target?.movieId?(c.contains?'Remove film':'Add film'):target?'Add all results':'View films');button.type='button';
   button.onclick=async()=>{button.disabled=true;try{
    if(!target){navigation?.push();dialog.close();setIntelligentSearchOpen(false);reset();$('category').value=String(c.id);render();return;}
    const removing=!!(target.movieId&&c.contains),result=await categoryWrite(`/api/categories/${c.id}/items`,removing?'DELETE':'PUT',target.movieId?{movieIds:[target.movieId]}:{filterQuery:target.filterQuery});
    status.textContent=removing?`Removed from ${c.name}.`:`Added ${result.added} ${result.added===1?'film':'films'} to ${c.name}.`;
    await refreshCategories();if($('category').value)render();await draw();
   }catch(error){status.textContent=error.message;button.disabled=false;}};row.append(button);
   if(!target){const remove=el('button','Delete category','text-button');remove.type='button';remove.onclick=async()=>{if(!confirm(`Delete category “${c.name}”? Its films remain in Kino Lantern.`))return;remove.disabled=true;try{await categoryWrite('/api/categories/'+c.id,'DELETE');await refreshCategories();render();status.textContent='Category deleted. Films remain in Kino Lantern.';await draw();}catch(error){status.textContent=error.message;remove.disabled=false;}};row.append(remove);}
   list.append(row);
  }
 }
 form.onsubmit=async event=>{event.preventDefault();create.disabled=true;try{await categoryWrite('/api/categories','POST',{name:input.value});input.value='';status.textContent='Category created.';await refreshCategories();await draw();}catch(error){status.textContent=error.message;}finally{create.disabled=false;}};
 try{await draw();}catch(error){status.textContent=error.message;}
}
$('manage-categories').onclick=()=>showCategories();$('categorize-results').onclick=()=>showCategories({filterQuery:lastResultQuery,total:lastResultTotal});$('close-categories').onclick=()=>$('categories-dialog').close();
async function refreshDownloadNotice(){
 if(document.hidden)return;
 try{
  if(!$('tab-downloads')||!$('download-review-notice'))return;
  const response=await frameFetch('/api/downloads',undefined,{background:true});if(!response.ok)return;
  const data=await response.json(),waiting=(data.jobs||[]).filter(job=>job.stage==='review');
  const notice=$('download-review-notice'),link=$('tab-downloads');if(!notice||!link)return;
  notice.hidden=!waiting.length;link.textContent=waiting.length?`Downloads · ${waiting.length} to review`:'Downloads';
  if(waiting.length){$('download-review-count').textContent=`${waiting.length} ${waiting.length===1?'download needs':'downloads need'} your review`;$('download-review-link').href='/downloads#download-'+waiting[0].hash;}
 }catch{/* Import status must not interrupt browsing or personal search. */}
}
refreshDownloadNotice();setInterval(refreshDownloadNotice,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDownloadNotice();});
async function load() {
  $('error').hidden = true;
  $('results').textContent = 'Loading your collection…';
  try {
    const [data,saved,recommended,seen]=await Promise.all([json('/api/browse/meta'),json('/api/watchlist'),json('/api/recommendations'),json('/api/watched'),refreshCategories().catch(()=>{})]);
    canIdentify=!!data.canIdentify;
    catalogueTotal=data.total;styleTotals=data.styleTotals;watchlist=new Set(saved.items.map(i=>i.movie_id));recommendations=new Set(recommended.items.map(i=>i.movie_id));watched=new Set(seen.items.map(i=>i.movie_id));
    for(const id of ['genre','country','language','year'])$(id).length=1;
    renderProviderOptions(data.providers);data.genres.forEach(g=>option($('genre'),g));option($('genre'),'unknown','Unknown / not listed');
    data.countries.forEach(c=>option($('country'),c));option($('country'),'unknown');data.years.forEach(y=>option($('year'),String(y)));
    (data.languages||[]).forEach(language=>option($('language'),language));option($('language'),'unknown','Not listed');
    if($('length').length===1){for(const [id,label] of lengthRanges)option($('length'),id,label);option($('length'),'unknown','Not listed');}
    renderSeriesOptions(data.filmSeries||[]);
    const incoming = new URLSearchParams(location.search);
    libraryAccount=saved.user?.email||'';
    const section=catalogueSection(incoming);
    const params=restoreLibraryParams(libraryAccount,section,incoming);
    $('exclude-documentaries').checked=params.get('excludeDocumentaries')==='1';
    $('exact-title').checked=params.get('exactTitle')==='1';
    controls.forEach(id => { if (params.has(id)) $(id).value = id === 'genre' && params.get(id) !== 'unknown' ? genreName(params.get(id)) : id==='language'&&params.get(id)!=='unknown'?spokenLanguageLabel(params.get(id)):params.get(id); });
    const maxResults=params.get('maxResults');
    $('max-ai-results').value=/^[1-9]\d?$/.test(maxResults??'')?maxResults:'20';
    if (!$('sort').value) $('sort').value = 'title';
    styleSelection=params.get('styleDirectors')||'';
    renderStyleDirectors();
    const openView=section==='catalog-plot'&&canIdentify&&!hasQuotedDialogue($('isearch').value)?'description':section;
    setIntelligentSearchOpen(['description','catalog-plot'].includes(openView)?openView:false);
    libraryReady=true;
    if (searchView==='catalog-plot'&&$('isearch').value.trim()) runIntelligentSearch();
    else if (searchView==='description'&&section==='catalog-plot'&&$('isearch').value.trim()) runFilmIdentification();
    else render();
    if (/^\d+$/.test(params.get('movie') || '')) showDetails(Number(params.get('movie')),{restoring:true});
  } catch (error) { $('frame-startup')?.remove(); $('error').hidden = false; $('error-message').textContent = error.message; $('results').textContent = 'Collection unavailable'; }
}
function render(more=false,delay=120){
 if(identifySignature&&identifySignature!==identificationParams().toString())resetIdentification();
 if(smartPhase!=='complete'){resetPickExplanations();resetPlotMatches();}
 $('categorize-results').disabled=true;
 clearTimeout(browseTimer);browseController?.abort();const sequence=++browseSequence;
 updateLibraryTab();updateFilterChips();
 const awaitingSearch=searchView==='description'||(searchView==='catalog-plot'&&smartResults===null);
 $('film-catalog-results').hidden=awaitingSearch;
 if(!more){catalogue=[];$('grid').replaceChildren();$('plot-grid').replaceChildren();updatePlotSections();$('load-more').hidden=true;$('empty').hidden=true;}
 if(awaitingSearch){$('results').textContent='';updateBrowseUrl();$('frame-startup')?.remove();return;}
 $('results').textContent=smartBusy?'Searching by meaning…':'Loading titles…';browseTimer=setTimeout(()=>fetchPage(more,sequence),delay);
}
async function fetchPage(more,sequence){
 browseController=new AbortController();try{
 const request=new URLSearchParams();controls.filter(id=>id!=='isearch').forEach(id=>{if($(id).value)request.set(id,$(id).value);});if($('region').value)request.set('region',$('region').value);
 if($('exact-title').checked)request.set('exactTitle','1');
 if($('exclude-documentaries').checked)request.set('excludeDocumentaries','1');if($('style').value&&styleSelection)request.set('styleDirectors',styleSelection);
 if(smartResults!==null)request.set('ids',[...smartResults,...plotExtras].map(r=>r.id).join(','));request.set('offset',String(more?catalogue.length:0));request.set('limit','48');
 if(plotMatchIds.size)request.set('plotFirst',[...plotMatchIds].join(','));
 const data=await frameFetch('/api/browse?'+request,{signal:browseController.signal},{read:response=>{
  if(!response.ok)throw new Error('Could not load titles. Please try again.');
  return response.json();
 }});
 if(sequence!==browseSequence)return;let rows=data.movies;catalogue=more?[...catalogue,...rows]:rows;catalogueTotal=data.catalogueTotal;
 if(!more&&request.get('search'))recentSearches.rememberTitle(request.get('search'));
 lastResultQuery=request.toString();lastResultTotal=data.total;$('categorize-results').disabled=!data.total||smartBusy||['edited','error'].includes(smartPhase);$('categorize-results').textContent=`Add all ${data.total.toLocaleString()} results to category`;
 const query=$('search').value.trim(),director=$('director').value.trim(),actor=$('actor').value.trim();updateStyleCounts(data.styleCounts);
  $('sort').options[0].textContent = smartResults ? 'Best match' : 'Title A–Z';
  $('intelligent-clear').hidden = !$('isearch').value && !smartResults && !smartBusy;
  if (smartBusy) rows = [];
  $('results').textContent = smartBusy ? 'Searching by meaning…' : `${data.total.toLocaleString()} ${data.total === 1 ? 'title' : 'titles'}${data.total !== catalogueTotal ? ` of ${catalogueTotal.toLocaleString()}` : ''}`;
  syncProviderOptions();
  $('reset').hidden = !$('category').value && !$('style').value && !$('isearch').value.trim() && !query && !director && !actor && !$('provider').value && !$('type').value && !$('genre').value && !$('country').value && !$('year').value && $('sort').value === 'title';
  if($('exclude-documentaries').checked||$('exact-title').checked||$('access').value)$('reset').hidden=false;
  if($('author').value.trim())$('reset').hidden=false;
  if($('language').value||$('length').value||$('series').value)$('reset').hidden=false;
  updateFilterChips();
  $('list').options[1].textContent = `Favorites (${watchlist.size})`;
  $('list').options[2].textContent = `My recommendations (${recommendations.size})`;
  $('list').options[3].textContent = `Watched (${watched.size})`;
  const {set:selectedSaved,label:selectedLabel}=personalList(selectedListKind());
  $('empty').querySelector('h3').textContent = $('list').value && !selectedSaved.size ? selectedLabel+' is empty' : 'No titles found';
  $('empty').querySelector('p').textContent = $('list').value && !selectedSaved.size ? (selectedListKind()==='watched'?'Choose All titles and mark a film as watched.':'Choose All titles and add a film to '+selectedLabel+'.') : $('provider').value==='none'?'Select one or more providers to see titles.':'Try another title or change your filters.';
  if(smartPhase==='edited'){$('empty').querySelector('h3').textContent='Ready to search';$('empty').querySelector('p').textContent='Choose Search my catalog to look for your updated clue.';}
  else if(smartPhase==='error'){$('empty').querySelector('h3').textContent='Search could not finish';$('empty').querySelector('p').textContent='Try Search my catalog again, or clear your description to browse the collection.';}
  else if(smartPhase==='complete'&&!rows.length){$('empty').querySelector('h3').textContent='No matches found';$('empty').querySelector('p').textContent='Try another description or change your filters.';}
  $('empty').hidden = smartBusy || data.total !== 0; if(!more)$('grid').replaceChildren();
  suggestDirectors($('empty').hidden||$('list').value?'':query,sequence);
  for (const movie of rows) {
    const card = el('button',null,'card'); card.type = 'button'; card.setAttribute('aria-label',`View ${movie.title}`);
    const art = image(movie.poster_url,movie.title); art.append(el('span',movie.providers.map(p => p.name).join(' · '),'badge'));if(watched.has(movie.workId??movie.id))art.append(el('span','✓ Watched','watched-badge'));
    card.append(art,el('h3',movie.title),el('div',[movie.content_type === 'series' ? 'Series' : 'Film',movie.year,countryName(movie.country)].filter(Boolean).join(' · '),'card-meta'));
    card.append(el('p',`Genre: ${movieGenres(movie).join(' · ') || 'Not listed'}`,'card-genres'));
    card.append(el('p',ratingLabel(movie.ratings?.[0]),'card-rating'));
    const smartMatch = smartResults?.find(r=>r.id===movie.id)??plotExtras.find(r=>r.id===movie.id);
    let evidence;
    if(smartMatch){ evidence=el('details',null,'smart-evidence'); evidence.append(el('summary','Why this match?')); if(smartMatch.reasons.length)evidence.append(el('p',smartMatch.reasons.join(' · '))); if(smartMatch.excerpt)evidence.append(el('p',smartMatch.excerpt)); else evidence.append(el('p','Closest match from the available metadata; no plot is stored.')); if(smartMatch.source==='subtitle'&&safeUrl(smartMatch.sourceUrl)){const source=el('a','Subtitle source ↗');source.href=safeUrl(smartMatch.sourceUrl);source.target='_blank';source.rel='noopener noreferrer';evidence.append(source);} }
    card.append(el('span','View full details ↗','view-details'));
    card.onclick = () => showDetails(movie.id); const item = el('div',null,'catalogue-item'); item.append(card,directorLinks(movie)); if(movie.filmSeries?.length)item.append(seriesLinks(movie)); if(evidence)item.append(evidence); item.append(watchButton(movie),watchButton(movie,'recommendations'),watchButton(movie,'watched'),categoryButton(movie)); if(inRecommendationsTab())item.append(recommendEmail.button(movie)); $(plotMatchIds.has(movie.id)?'plot-grid':'grid').append(item);
  }
  updatePlotSections();
  if(jumpToPlotMatches){
   jumpToPlotMatches=false;
   if(!$('plot-matches-section').hidden && !$('details').open && !$('categories-dialog').open){
    const heading=$('plot-matches-heading');
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start'});
   }
  }
  $('load-more').hidden = catalogue.length >= data.total;
  $('load-more').textContent = `Show more titles (${catalogue.length} of ${data.total})`;
  updateBrowseUrl();
  if(!smartBusy)$('frame-startup')?.remove();
 }catch(error){if(error.name==='AbortError'||sequence!==browseSequence)return;$('frame-startup')?.remove();$('results').textContent=error.message;$('error').hidden=false;$('error-message').textContent=error.message;}
}
function browseViewParams(){
  const params = new URLSearchParams(); controls.forEach(id => { if ($(id).value && !(id === 'sort' && $(id).value === 'title')) params.set(id,$(id).value); });
  if (searchView) params.set('view',searchView);
  const maxResults=$('max-ai-results').value;
  if (searchView==='description'&&/^[1-9]\d?$/.test(maxResults)&&maxResults!=='20') params.set('maxResults',maxResults);
  if($('exclude-documentaries').checked)params.set('excludeDocumentaries','1');
  if($('exact-title').checked)params.set('exactTitle','1');
  if ($('style').value && styleSelection) params.set('styleDirectors',styleSelection);
  return params;
}
function rememberBrowseView(params=browseViewParams()){
  if(libraryReady)rememberLibraryParams(libraryAccount,catalogueSection(params),params);
}
window.addEventListener('pagehide',()=>rememberBrowseView());
function updateBrowseUrl(){
  const params=browseViewParams();
  rememberBrowseView(params);
  if (openMovieId != null) params.set('movie',String(openMovieId));
  history.replaceState(history.state,'',location.pathname + (params.size ? '?' + params : ''));
}
function reset(preserveList=false) { styleSelection=''; clearIntelligentSearch(false); $('exclude-documentaries').checked=false; $('exact-title').checked=false; document.querySelectorAll('[role=listbox]').forEach(n=>n.hidden=true); document.querySelectorAll('[role=combobox]').forEach(n=>{n.setAttribute('aria-expanded','false');n.removeAttribute('aria-activedescendant');}); controls.filter(id=>id!=='list'||!preserveList).forEach(id => $(id).value = id === 'sort' ? 'title' : ''); renderStyleDirectors(); render(); }
let similarityModePreference=new URLSearchParams(location.search).get('compare')==='themes'?'themes':'story';
function similarFilms(movie,request){
 const section=el('section',null,'similar-films');
 section.setAttribute('aria-label','Find similar films');
 const heading=el('h3','Related stories and themes'),note=el('p','Compare plots and shared subjects. Visual style is not assessed.','similar-note');
 const filters=el('div',null,'similar-filters'),selectors=[];
 const button=el('button','Find similar films','text-button');button.type='button';
 const status=el('p',null,'similar-status');status.setAttribute('role','status');
 const list=el('div',null,'similar-list');let searched=false;
 const modeLabel=el('label',null,'similar-mode'),mode=el('select');
 for(const [value,label] of [['story','Story and plot'],['themes','Themes — local AI pilot']]){const item=el('option',label);item.value=value;mode.append(item);}
 mode.value=similarityModePreference;
 const updateModeNote=()=>{note.textContent=mode.value==='themes'?'Compare central themes, with a smaller contribution from supporting themes. Context and omitted details are excluded.':'Compare plots and shared subjects. Visual style is not assessed.';};
 updateModeNote();
 modeLabel.append(el('span','Compare'),mode);selectors.push(['mode',mode]);mode.onchange=()=>{similarityModePreference=mode.value;updateModeNote();if(searched)run();};
 for(const [key,label] of [['country','Country'],['language','Spoken language'],['year','Year'],['style','Style']]){
  const wrapper=el('label'),select=$(key).cloneNode(true);select.removeAttribute('id');select.removeAttribute('name');select.value='';
  wrapper.append(el('span',label),select);filters.append(wrapper);selectors.push([key,select]);
  select.onchange=()=>{if(searched)run();};
 }
 async function run(){
  similarController?.abort();const controller=new AbortController();similarController=controller;searched=true;
  button.disabled=true;status.textContent='Finding related films…';list.replaceChildren();
  const params=new URLSearchParams();for(const [key,select] of selectors)if(select.value)params.set(key,select.value);
  try{
   const response=await frameFetch(`/api/movies/${movie.id}/similar?`+params,{signal:controller.signal}),data=await response.json();
   if(request!==detailRequest||!$('details').open)return;
   if(!response.ok)throw new Error(data.error||'Similar films could not be loaded.');
   status.textContent=data.results.length?`Similar to ${data.seed.title} (${data.seed.year}) · ${data.results.length} suggestions`:'No close matches with these filters. Try another country, year or style.';
   if(data.basis?.themes)status.textContent+=` · Local themes pilot: ${data.pilotFilms} profiled films in this selection. `+
    (data.sourceProfileStatus==='draft'||data.results.some(item=>item.profileStatus==='draft')?'Includes unreviewed AI proposals.':'Profiles reviewed by the catalogue owner.');
   for(const item of data.results){
    const card=el('button',null,'similar-card');card.type='button';card.setAttribute('aria-label',`View ${item.title}`);
    card.title=item.plot?.trim()||'A plot is not available for this film.';
    card.setAttribute('aria-description',card.title);
    const text=el('div');text.append(el('strong',item.title),el('p',[item.year,countryName(item.country)].filter(Boolean).join(' · '),'card-meta'),el('p',ratingLabel(item.ratings?.[0]),'card-rating'),el('p',item.reasons.join(' · '),'similar-reasons'));
    card.append(image(item.poster_url,item.title),text);card.onclick=()=>showDetails(item.id,{fromSimilar:true,trigger:card});list.append(card);
   }
   button.textContent='Refresh similar films';
  }catch(error){if(error.name!=='AbortError'&&request===detailRequest)status.textContent=error.message;}
  finally{if(similarController===controller)button.disabled=false;}
 }
 section.resumePending=()=>{if(status.textContent==='Finding related films…')run();};
 button.onclick=run;section.append(heading,note,modeLabel,themeProfileEditor(movie,request,()=>{mode.value='themes';similarityModePreference='themes';updateModeNote();run();}),filters,button,status,list);return section;
}
function themeProfileEditor(movie,request,preview){
 const panel=el('details',null,'theme-profile'),summary=el('summary','Theme profile — local AI pilot'),content=el('div');
 const reload=el('button','Reload profile','text-button');reload.type='button';
 let loaded=false;
 async function loadProfile(){
  content.replaceChildren(el('p','Loading the saved local profile…','similar-note'));
  try{
   const response=await frameFetch(`/api/movies/${movie.id}/theme-profile`),data=await response.json();
   if(request!==detailRequest)return;if(!response.ok)throw new Error(data.error||'Profile unavailable');
   content.replaceChildren();const record=data.record;
   if(!record){content.append(el('p','This film has no profile in the local pilot yet. Profiles are prepared in the background.','similar-note'));return;}
   const editorial=record.model?.startsWith('Editorial proposal');
   content.append(el('p',record.status==='reviewed'?'Reviewed profile · local analysis':editorial?'Unreviewed editorial proposal':'Unreviewed local AI proposal','theme-profile-status'),
    el('p','These are interpretations. Check the evidence and decide which ideas are central, supporting, or simply context.','similar-note'));
   const summaryLabel=el('label',null,'theme-summary'),summary=el('textarea');summary.value=record.profile.summary;summary.maxLength=400;summary.rows=3;summary.disabled=!data.canEdit;
   summaryLabel.append(el('span','Profile summary'),summary);content.append(summaryLabel);
   const descriptions=record.sources.filter(source=>!source.originId?.startsWith('subject-'));
   if(descriptions.length){const evidence=el('details');evidence.append(el('summary','Descriptions available for review'));
    for(const description of descriptions){if(description.label)evidence.append(el('p',description.label,'similar-note'));evidence.append(el('p',description.text,'description'));}content.append(evidence);}
   const edits=[];
   for(const item of record.profile.items){
    const box=el('div',null,'theme-item'),label=el('label'),input=el('input');input.type='text';input.value=item.label;input.maxLength=90;input.disabled=!data.canEdit;
    label.append(el('span','Theme or detail'),input);
    const roleLabel=el('label'),role=el('select');role.disabled=!data.canEdit;
    for(const [value,text] of [['central','Central theme'],['supporting','Supporting theme'],['context','Context / setting'],['omit','Omit']]){const option=el('option',text);option.value=value;role.append(option);}role.value=item.role;
    roleLabel.append(el('span','Importance'),role);box.append(label,roleLabel,el('p',(editorial?'Editorial confidence: ':'Original AI self-rating: ')+item.confidence+' · not verified','similar-note'));
    const evidence=el('details'),quote=el('blockquote',item.quote);evidence.append(el('summary','Source evidence'),quote);
    const source=record.sources.find(source=>source.id===item.sourceId);
    if(source?.label)evidence.append(el('p',source.label,'similar-note'));
    if(source&&safeUrl(source.url)){const link=el('a','Open source ↗');link.href=safeUrl(source.url);link.target='_blank';link.rel='noopener noreferrer';evidence.append(link);}
    box.append(evidence);content.append(box);edits.push({id:item.id,input,role});
   }
   for(const uncertainty of record.profile.uncertainties||[])content.append(el('p','Uncertainty: '+uncertainty,'similar-note'));
   const message=el('p',null,'similar-status');message.setAttribute('role','status');
   if(data.canEdit){const save=el('button','Save my review','text-button');save.type='button';
    save.onclick=async()=>{save.disabled=true;message.textContent='Saving review…';try{
     const response=await frameFetch(`/api/movies/${movie.id}/theme-profile`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:record.revision,summary:summary.value,items:edits.map(item=>({id:item.id,label:item.input.value,role:item.role.value}))})});
     const result=await response.json();if(!response.ok)throw new Error(result.error||'Review could not be saved');
     await loadProfile();
    }catch(error){message.textContent=error.message;save.disabled=false;}};content.append(save);
   }
   const use=el('button',record.status==='reviewed'?'Compare these themes':'Preview these proposed themes','text-button');use.type='button';use.onclick=preview;
   content.append(use,message);
  }catch(error){content.replaceChildren(el('p',error.message,'similar-note'));}
 }
 reload.onclick=loadProfile;panel.ontoggle=()=>{if(panel.open&&!loaded){loaded=true;loadProfile();}};
 panel.append(summary,reload,content);return panel;
}
function updateDetailCloseButton(){
 const button=$('close'),label=detailHistory.canGoBack?'Back to similar movies':'Close movie details';
 button.textContent=detailHistory.canGoBack?'←':'×';button.setAttribute('aria-label',label);button.title=label;
}
function restorePreviousDetails(){
 const previous=detailHistory.back();if(!previous)return false;
 similarController?.abort();similarController=previous.controller;
 openMovieId=previous.id;detailRequest=previous.request;similarityModePreference=previous.mode;
 $('detail-content').replaceChildren(...previous.nodes);updateDetailCloseButton();
 const url=new URL(location.href);url.searchParams.set('movie',String(previous.id));history.replaceState(history.state,'',url.pathname+url.search);
 requestAnimationFrame(()=>{if(detailRequest!==previous.request||!$('details').open)return;
  $('details').scrollTop=previous.scrollTop;previous.trigger?.focus({preventScroll:true});});
 return true;
}
function closeDetails(){if(navigation?.back())return;if(!restorePreviousDetails())$('details').close();}
async function showDetails(id,{fromSimilar=false,trigger=null,restoring=false}={}) {
  if(!restoring)navigation?.push();
  const snapshot=fromSimilar&&$('details').open&&openMovieId!==null?{
   id:openMovieId,nodes:[...$('detail-content').childNodes],scrollTop:$('details').scrollTop,
   mode:similarityModePreference,controller:similarController,trigger,
  }:null;
  const request=detailRequest=restoring?detailHistory.refresh():detailHistory.open(snapshot);
  similarController?.abort();
  openMovieId = id;
  const cardUrl = new URL(location.href); cardUrl.searchParams.set('movie',String(id));
  history.replaceState(history.state,'',cardUrl.pathname + cardUrl.search);
  updateDetailCloseButton();
  $('detail-content').replaceChildren(el('p','Loading movie details…','detail-loading'));
  if(tvMode&&!$('details').open)$('details').style.top=`${scrollY}px`;
  if (!$('details').open) $('details').showModal();
  $('details').scrollTop=0;
  if(tvMode)scrollTo(0,$('details').offsetTop);
  try {
    const movie = await json(`/api/movies/${id}`);
    if (request !== detailRequest || !$('details').open) return;
    const hero = image(movie.poster_url,movie.title); hero.className = 'detail-hero';
    const body = el('div',null,'detail-body');
    const title = el('h2',movie.title); title.id = 'detail-title';
    const seconds = movie.duration_seconds;
    const runtime = seconds ? [seconds >= 60 ? `${Math.floor(seconds / 60)} min` : null, seconds % 60 ? `${seconds % 60} sec` : null].filter(Boolean).join(' ') : movie.runtime_minutes ? movie.runtime_minutes + ' min' : null;
    body.append(el('p','FULL MOVIE DETAILS','detail-kicker'),title,el('div',[movie.content_type === 'series' ? 'Series' : 'Film',movie.year,countryName(movie.country),movie.season_count ? `${movie.season_count} ${movie.season_count === 1 ? 'season' : 'seasons'}` : null,runtime].filter(Boolean).join(' · '),'detail-meta'));
    if(movie.anthology?.length){const note=el('p','Anthology · a collection of short films or separate stories in one feature','anthology-note');note.title='Identified from '+movie.anthology.join('; ');body.append(note);}
    if(movie.filmSeries?.length)body.append(seriesLinks(movie));
    body.append(watchButton(movie),watchButton(movie,'recommendations'),watchButton(movie,'watched'));
    body.append(categoryButton(movie));
    if(inRecommendationsTab()||recommendations.has(movie.workId??movie.id))body.append(recommendEmail.button(movie));
    body.append(similarFilms(movie,request));
    if(movie.director_scope==='series_episodes')body.append(el('p','Whole-series metadata: these directors, cast credits and season totals cover the full series. They do not identify the episodes offered by a provider.','detail-note'));
    for(const related of movie.relatedTitles||[]){const link=el('button','View separate listing: '+related.title,'text-button');link.type='button';link.onclick=()=>showDetails(related.id);body.append(link);}
    const facts = el('dl');
    const subtitleStatus = movie.iSearchSubtitles === true ? 'English subtitles indexed'
      : movie.iSearchSubtitles === false ? 'Not indexed' : 'Status unavailable';
    facts.append(el('dt','I-search subtitles'),el('dd',subtitleStatus));
    const rating=movie.ratings?.[0],ratingDetail=el('dd'),ratingText=ratingLabel(rating);
    if(rating&&safeUrl(rating.sourceUrl)){const source=el('a',ratingText);source.href=safeUrl(rating.sourceUrl);source.target='_blank';source.rel='noopener noreferrer';ratingDetail.append(source);
     if(Number.isFinite(Date.parse(rating.checkedAt)))ratingDetail.append(el('small','As of '+new Date(rating.checkedAt).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'}),'rating-checked-at'));
    }else ratingDetail.textContent=ratingText;
    facts.append(el('dt','Community rating'),ratingDetail);
    const genres = movieGenres(movie);
    const languages = movieSpokenLanguages(movie);
    for (const [label,value] of [['Type',movie.content_type === 'series' ? 'Series' : 'Film'],['Year',movie.year || 'Not listed'],['Production country',countryName(movie.country)],['Runtime',runtime || 'Not listed'],[movie.director_scope==='series_episodes'?'Seasons (whole series)':'Seasons',movie.season_count],[movie.director_scope==='series_episodes'?'Episode directors (whole series)':'Director',displayDirectors(movie,directorLabels).join(', ') || 'Not listed'],['Genres',genres.join(', ') || 'Not listed'],[movie.director_scope==='series_episodes'?'Cast (whole series)':'Cast',displayActors(movie,actorLabels).join(', ') || 'Not listed'],['Spoken languages',languages.join(', ')],['Subtitles',movie.subtitles],['Language / subtitles',movie.language_subtitles]]) if (value) { const detail=el('dd');if(label==='Episode directors (whole series)'){const credits=el('details');credits.append(el('summary','Show aggregated episode director credits'),directorLinks(movie,true));detail.append(credits);}else detail.append(label==='Director'?directorLinks(movie):label==='Cast'||label==='Cast (whole series)'?actorLinks(movie):document.createTextNode(String(value)));facts.append(el('dt',label),detail); }
    if(movie.literarySources?.length){const sources=el('dd'),names=[...new Set(movie.literarySources.map(s=>s.name))];names.forEach((name,i)=>{if(i)sources.append(', ');const link=el('a',name);link.href='/?'+new URLSearchParams({author:name});sources.append(link);});facts.append(el('dt','Based on works by'),sources);}
    body.append(el('p',movie.description || 'A description is not available for this film.','description'),facts);
    if(movie.subjects?.length){const subjects=el('details',null,'extended-plot');subjects.append(el('summary','Subjects'),el('p',[...new Set(movie.subjects.map(s=>s.name))].join(', '),'description'));const sources=new Map(movie.subjects.map(s=>[s.source,s.sourceUrl]));for(const [source,url] of sources){const link=el('a',source==='tmdb'?'Subjects from TMDB':'Subject source');link.href=safeUrl(url);link.target='_blank';link.rel='noopener noreferrer';subjects.append(link);}body.append(subjects);}
    for (const plot of movie.extendedPlots || []) {
      const expanded = el('details',null,'extended-plot'); expanded.append(el('summary','Extended plot — may contain spoilers'),el('p',plot.plot,'description'));
      const credit = el('p',null,'plot-credit'), omdb = plot.source === 'omdb';
      const source = el('a',omdb ? 'OMDb' : plot.source==='tmdb'?'TMDB':'official source'); source.href = safeUrl(plot.source_url) || 'https://www.omdbapi.com/'; source.target = '_blank'; source.rel = 'noopener noreferrer';
      credit.append(omdb||plot.source==='tmdb' ? 'Plot from ' : 'Summary based on ',source);
      if (omdb) { const license = el('a','CC BY-NC 4.0'); license.href = 'https://creativecommons.org/licenses/by-nc/4.0/'; license.target = '_blank'; license.rel = 'noopener noreferrer'; credit.append(' · ',license); }
      credit.append(` · Retrieved ${new Date(plot.checked_at).toLocaleDateString()}`); expanded.append(credit); body.append(expanded);
    }
    body.append(critiqueSection(movie,{fetcher:frameFetch,isCurrent:()=>request===detailRequest&&$('details').open}));
    const permalink = el('a','Link to this details card ↗','details-permalink'); permalink.href = cardUrl.pathname + cardUrl.search; body.append(permalink);
    body.append(el('h3','Ways to watch'));
    // Sent only to members who can use the home library.
    if(movie.homeLibraryModule){const home=el('div');body.append(home);import(movie.homeLibraryModule).then(library=>home.replaceWith(library.default(movie,{fetcher:frameFetch,onChanged:async()=>{render();try{const meta=await json('/api/browse/meta');renderProviderOptions(meta.providers);}catch{}}}))).catch(()=>{});}
    for(const film of movie.publicFilms||[]){
      const box=el('div',null,'watch-box'),info=el('div'),play=el('a','Watch now','watch-link');
      info.append(el('strong','Public domain'),el('p','Free to watch here in Kino Lantern.'));
      play.href=film.url+'?returnTo='+encodeURIComponent(location.pathname+location.search+location.hash);play.target='_blank';play.rel='noopener noreferrer';
      box.append(info,play);body.append(box);
    }
    const region=$('region').value;
    if(region)body.append(regionalBox(movie,region));
    const listings=region?movie.listings.filter(listing=>!usTmdbProviders[listing.provider_id]):movie.listings;
    if(region&&listings.length)body.append(el('p','Other catalogues — availability in '+regionNames[region]+' has not been verified:','regional-note'));
    for (const listing of listings) {
      const box = el('div',null,'watch-box'); const info = el('div');
      const catalogueOnly = listing.details_status?.startsWith('catalogue_only');
      info.append(el('strong',listing.name),el('p',listing.accessOptions?.length?[...new Set(listing.accessOptions.map(accessLabel))].join('\n'):catalogueOnly ? 'Listed in the catalogue; the film detail page is unavailable. Search the provider for access.' : listing.details_status === 'free_official_player_region_unverified' ? 'Free official embedded player. US playback has not been individually verified. Check the listed subtitle options.' : listing.details_status === 'official_player_links_region_unverified' ? 'Official studio player links are available on the film page. Playback regions and subtitle languages have not been verified.' : listing.details_status === 'upcoming' ? 'Coming soon in the US. Not currently available through the subscription catalogue.' : listing.details_status === 'no_current_subscription_offer' ? 'No current US subscription offer was confirmed in this catalogue snapshot.' : listing.offers.length ? listing.offers.map(o => `${o.country_code} · ${o.access_type}`).join(' / ') : 'Regional availability has not been verified.','access-summary'));
      if(listing.details_status==='tmdb_justwatch_us_series_scope_unverified')info.append(el('p','Series-level listing; available episodes and their credits are unverified. A provider may offer only a subseries, selected seasons or individual episodes.'));
      if(listing.provider_id==='prime_video')info.append(el('p','Availability: JustWatch via TMDB. The link opens regional access options; current prices must be checked there.'));
      if(listing.provider_id==='netflix')info.append(el('p','US Netflix availability supplied by JustWatch via TMDB. The link opens the regional watch page.'));
      if(listing.provider_id==='hbo_max')info.append(el('p','US HBO Max subscription availability supplied by JustWatch via TMDB. The link opens regional watch options; Amazon add-ons are outside this catalogue.'));
      if(listing.provider_id==='hulu')info.append(el('p','US Hulu subscription availability supplied by JustWatch via TMDB. The link opens regional watch options. Hulu Live TV and premium add-ons are outside this catalogue.'));
      info.append(el('p',`Catalogue checked: ${listing.checked_at ? new Date(listing.checked_at).toLocaleDateString() : 'Not listed'}`));
      if (listing.offers.length) info.append(el('p',`Availability snapshot: ${new Date(listing.checked_at).toLocaleDateString()}. Check the provider for current access.`));
      box.append(info);
      const url = safeUrl(listing.watch_url);
      if (url) { const link = el('a',listing.provider_id==='prime_video'?'Check access options ↗':`${catalogueOnly ? 'Find' : 'View'} on ${listing.name} ↗`,'watch-link'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; box.append(link); }
      body.append(box);
    }
    $('detail-content').replaceChildren(hero,body);
  } catch (error) { if (request === detailRequest) $('detail-content').replaceChildren(el('p',error.message,'detail-error')); }
}
$('close').onclick = closeDetails;
$('details').addEventListener('cancel',event=>{if(navigation?.canGoBack||detailHistory.canGoBack){event.preventDefault();closeDetails();}});
$('details').addEventListener('toggle',event=>{if(tvMode&&event.newState==='open')$('details').style.top=`${scrollY}px`;});
$('details').addEventListener('close',()=>{if(restoringView||$('details').open)return; similarController?.abort();openMovieId = null;detailRequest=detailHistory.close();updateDetailCloseButton();const url = new URL(location.href); url.searchParams.delete('movie'); history.replaceState(history.state,'',url.pathname + url.search); });
$('details').addEventListener('click',event => { if (event.target === $('details')) { const box = $('details').getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDetails(); } });
controls.filter(id=>!['isearch','style','list','provider'].includes(id)).forEach(id => $(id).addEventListener(['search','director','actor'].includes(id) ? 'input' : 'change',()=>{ render(false,['director','actor'].includes(id)?350:120); if(smartResults || smartBusy) scheduleIntelligentSearch(); }));
$('reset').onclick = $('empty-reset').onclick = () => reset($('intelligent-form').hidden);
$('retry').onclick = load;
$('load-more').onclick = () => { visibleLimit += 48; render(true); };
const chipLabels={genre:'Genre',year:'Year',country:'Country',language:'Language',type:'Type',length:'Length',access:'Access',style:'Style',director:'Director',actor:'Actor',author:'Based on',category:'Category',series:'Film series'};
function controlText(id){const control=$(id);return control.tagName==='SELECT'?(control.selectedOptions[0]?.textContent||control.value):control.value.trim();}
function filterChip(text,clear){
 const chip=el('button',null,'filter-chip');chip.type='button';chip.setAttribute('aria-label','Remove filter '+text);
 chip.append(el('span',text),el('span','✕','filter-chip-x'));
 chip.onclick=()=>{clear();render();if(smartResults||smartBusy)scheduleIntelligentSearch();};
 return chip;
}
function updateFilterChips(){
 const chips=[];
 for(const [id,label] of Object.entries(chipLabels))if($(id).value.trim())chips.push(filterChip(`${label}: ${controlText(id)}`,()=>{$(id).value='';if(id==='style'){styleSelection='';renderStyleDirectors();}}));
 if($('provider').value){syncProviderOptions();chips.push(filterChip('Providers: '+$('provider-summary').textContent,()=>{$('provider').value='';syncProviderOptions();}));}
 if($('exclude-documentaries').checked)chips.push(filterChip('No documentaries',()=>{$('exclude-documentaries').checked=false;}));
 $('filter-chip-list').replaceChildren(...chips);
 $('filter-chips').hidden=!chips.length&&$('reset').hidden;
 document.querySelectorAll('.filter-pill').forEach(pill=>pill.classList.toggle('is-active',!!pill.querySelector('select')?.value&&!pill.closest('.results-actions')));
 $('provider-panel').classList.toggle('is-active',!!$('provider').value);
 const more=['director','actor','author'].filter(id=>$(id).value.trim()).length+($('exclude-documentaries').checked?1:0);
 document.querySelector('.filter-drawer>summary').textContent=more?`+ More filters (${more})`:'+ More filters';
}
// Filter menus behave like dropdowns: one open at a time, closed by Escape or a click elsewhere.
document.addEventListener('click',event=>{if(event.target===$('search'))return;for(const pop of document.querySelectorAll('.filter-pop[open],.title-search .recent-searches[open]'))if(!pop.contains(event.target))pop.open=false;});
document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;const open=document.querySelector('.filter-pop[open]');if(open){open.open=false;open.querySelector('summary')?.focus();}});
$('search').addEventListener('focus',()=>{const menu=document.querySelector('.title-search .recent-searches');if(menu&&!$('search').value&&recentSearches.recentNames('title').length)menu.open=true;});
$('search').addEventListener('input',()=>{const menu=document.querySelector('.title-search .recent-searches');if(menu)menu.open=false;});

initializeViewNavigation();
load();


for(const field of ['director','actor','author'])setupPeopleHints({
 input:$(field),list:$(field+'-hints'),normalize:directorKey,
 timeoutMs:field==='author'?45000:12000,
 getRecent:()=>recentSearches.recentNames(field),remember:name=>recentSearches.rememberName(field,name),
 fetchMatches:async(query,signal)=>{const response=await frameFetch('/api/people?'+new URLSearchParams({kind:field,q:query}),{signal});if(!response.ok)throw Error('Name lookup failed');return (await response.json()).names;},
 onSelect:()=>{render();if(smartResults||smartBusy)scheduleIntelligentSearch();}
});

function watchButton(movie,kind='watchlist') {
  const button = el('button',null,'watchlist-button'); button.type = 'button';
  const id = movie.workId ?? movie.id;
  button.dataset.listKind=kind;
  button.dataset.movieId = id;
  button.dataset.movieTitle = movie.title;
  updateWatchButton(button);
  button.onclick = () => toggleWatch(id,movie.title,kind);
  return button;
}
function updateWatchButton(button) {
  const kind=button.dataset.listKind||'watchlist',{set:list,busy,label}=personalList(kind);
  const id = Number(button.dataset.movieId), saved = list.has(id);
  button.textContent = kind==='recommendations'?(saved?'✓ Recommended · Remove':'+ Recommend'):kind==='watched'?(saved?'✓ Watched · Undo':'+ Mark as watched'):(saved ? '✓ Favorited · Remove' : '+ Add to Favorites');
  button.setAttribute('aria-pressed',String(saved));
  button.setAttribute('aria-label',kind==='watched'?(saved?'Unmark ':'Mark ')+button.dataset.movieTitle+' as watched':(saved ? 'Remove ' : 'Add ') + button.dataset.movieTitle + (saved ? ' from '+label : ' to '+label));
  button.disabled = busy.has(id);
}
async function toggleWatch(id,title,kind='watchlist') {
  const {set:list,busy,label}=personalList(kind);
  if (busy.has(id)) return;
  busy.add(id);
  document.querySelectorAll('.watchlist-button').forEach(updateWatchButton);
  try {
    const saved = !list.has(id);
    const response = await frameFetch('/api/'+kind+'/' + id,{method:saved?'PUT':'DELETE',headers:{'Content-Type':'application/json'}});
    if (!response.ok) {const data=await response.json().catch(()=>({}));throw new Error(data.error || 'Could not update '+label+'. Please try again.');}
    if (saved) list.add(id); else list.delete(id);
    $('watch-status').textContent = title + (kind==='watched'?(saved?' marked as watched.':' unmarked as watched.'):saved ? ' added to '+label+'.' : ' removed from '+label+'.');
    $('watch-status').hidden = false;
    render(); if (smartResults && $('list').value) scheduleIntelligentSearch();
  } catch(error) { $('watch-status').textContent = error.message; $('watch-status').hidden = false; }
  finally { busy.delete(id); document.querySelectorAll('.watchlist-button').forEach(updateWatchButton); }
}

// The account's private lists, keyed by their API name.
function personalList(kind){return kind==='recommendations'?{set:recommendations,busy:recommendationBusy,label:'My recommendations'}:kind==='watched'?{set:watched,busy:watchedBusy,label:'Watched'}:{set:watchlist,busy:watchBusy,label:'Favorites'};}
function selectedListKind(){return {'to-watch':'watchlist',recommendations:'recommendations',watched:'watched'}[$('list').value];}
let smartTimer;
let searchView=false,canIdentify=false,fallbackNote='';
// A line in double quotes is searched in subtitles; anything else is a description for the AI.
const hasQuotedDialogue=value=>/"[^"\n]*[\p{L}\p{N}][^"\n]*"|“[^”\n]*[\p{L}\p{N}][^”\n]*”/u.test(String(value));
let identifySignature='',identifyBusy=false,identifyQueued='',identifyRevision=0;
function intelligentParams(){
 const params=new URLSearchParams({q:$('isearch').value.trim()});
 controls.filter(id=>!['isearch','sort'].includes(id)).forEach(id=>{if($(id).value)params.set(id,$(id).value);});if($('region').value)params.set('region',$('region').value);
 if($('style').value&&styleSelection)params.set('styleDirectors',styleSelection);
 if($('exclude-documentaries').checked)params.set('excludeDocumentaries','1');
 if($('exact-title').checked)params.set('exactTitle','1');
 return params;
}
function identificationParams(){
 const params=new URLSearchParams({q:$('isearch').value.trim()}),limit=$('max-ai-results').value;
 for(const id of ['actor','director','year','country','language','genre','type','length']){
  if($(id).value)params.set(id,$(id).value);
 }
 if(limit)params.set('maxResults',String(Number(limit)));
 return params;
}
function resetIdentification(){
 identifyRevision++;
 identifyQueued='';identifySignature='';
 $('identify-film-status').textContent='';
 $('identify-film-results').replaceChildren();
}
$('preview-identify').onclick=()=>{
 const limit=$('max-ai-results');
 if(limit.reportValidity&&!limit.reportValidity())return;
 const params=identificationParams(),status=$('identify-film-status');
 if(!params.get('q')){status.textContent='Enter a hint to preview the request.';$('isearch').focus();return;}
 window.open('/api/isearch/identify-preview?'+params,'_blank','noopener');
};

async function runFilmIdentification(){
 if($('identify-film-controls').hidden)return;
 const limit=$('max-ai-results');
 if(limit.reportValidity&&!limit.reportValidity())return;
 const params=identificationParams(),status=$('identify-film-status'),list=$('identify-film-results');
 const signature=params.toString();
 if(!params.get('q')||identifySignature===signature)return;
 if(identifyBusy){identifyQueued=signature;return;}
 identifyBusy=true;identifyQueued='';identifySignature=signature;
 const revision=identifyRevision;
 const isCurrent=()=>identifyRevision===revision&&identifySignature===signature&&identificationParams().toString()===signature;
 recentSearches.rememberIntelligent(params.get('q'));
 $('intelligent-clear').hidden=false;
 updateBrowseUrl();
 params.set('identify','1');
 status.textContent='Identifying the film…';
 try{
  const {response,data}=await frameSearchResponse('/api/isearch?'+params,{method:'POST',headers:{'Content-Type':'application/json'}});
  if(!isCurrent())return;
  if(!response.ok)throw Object.assign(new Error(data.error||'Could not identify the film.'),{status:response.status});
  if(data.outOfScope){status.textContent='This search is for films and series. Try a title, a scene, or a film-related clue.';return;}
  const labels={match:'In Kino Lantern',ambiguous:'Multiple catalog entries',unmatched:'Not in Kino Lantern',filtered:'In Kino Lantern, outside the selected filters'};
  const ordered=[
   ...data.guesses.filter(guess=>guess.catalogStatus==='match'),
   ...data.guesses.filter(guess=>guess.catalogStatus==='filtered'),
   ...data.guesses.filter(guess=>!guess.movieId),
  ];
  list.replaceChildren(...ordered.map(guess=>{
   const row=el('li',null,'film-suggestion'), title=el('strong',`${guess.title} (${guess.year})`);
   const status=el('span',labels[guess.catalogStatus],'film-suggestion-status');
   if(guess.catalogStatus==='match')status.classList.add('verified');
   row.append(title,status);
   const details=[guess.director,guess.excludedBy?.join(', ')].filter(Boolean).join(' · ');
   if(details)row.append(el('p',details));
   if(guess.reason)row.append(el('p',guess.reason));
   if(guess.movieId){
    const link=el('a','View in Kino Lantern','film-suggestion-link');
    link.href='/?'+new URLSearchParams({movie:guess.movieId});
    link.onclick=event=>{
     if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
     event.preventDefault();
     showDetails(guess.movieId);
    };
    row.append(link);
   }
   return row;
  }));
  const found=data.guesses.some(guess=>guess.movieId);
  status.textContent=!data.guesses.length?'No likely title found.':found?'Suggested titles':(data.guesses.length===1?'This sounds like a film that is not in Kino Lantern.':'These films may fit, but none of them is in Kino Lantern.');
 }catch(error){if(isCurrent()){identifySignature='';status.textContent=error.message;if([429,502,503].includes(error.status))searchByPlotInstead(error.message);}}
 finally{
  identifyBusy=false;
  const queued=identifyQueued;
  identifyQueued='';
  if(queued&&queued===identificationParams().toString())await runFilmIdentification();
 }
}
let explanationParams,plotParams,plotMatchIds=new Set(),plotExtras=[],jumpToPlotMatches=false;
function updatePlotSections(){
 $('plot-matches-section').hidden=!$('plot-grid').childElementCount;
 $('plot-matches-heading').textContent=`Plot matches (${plotMatchIds.size})`;
 $('more-results-heading').hidden=!$('plot-grid').childElementCount||!$('grid').childElementCount;
}
function resetPlotMatches(params=null){
 plotParams=params;
 plotMatchIds=new Set();
 plotExtras=[];
 jumpToPlotMatches=false;
 $('plot-check').hidden=!params;
 $('check-plots').disabled=false;
 $('plot-check-status').textContent='';
}
$('check-plots').onclick=async()=>{
 if(!plotParams||$('check-plots').disabled)return;
 const sequence=smartSequence,params=new URLSearchParams(plotParams),button=$('check-plots');
 const status=$('plot-check-status');
 params.set('plotMatches','1');
 button.disabled=true;status.textContent='Checking plot evidence…';
 try{
  const {response,data}=await frameSearchResponse('/api/isearch?'+params,{method:'POST',headers:{'Content-Type':'application/json'},signal:smartController?.signal});
  if(sequence!==smartSequence)return;
  if(!response.ok)throw new Error(data.error||'Could not check plot matches.');
  const ids=new Set(data.ids),previous=plotMatchIds;
  plotExtras=(data.additional??[]).filter(({id})=>ids.has(id));
  const available=new Set([...smartResults,...plotExtras].map(({id})=>id));
  plotMatchIds=new Set([...ids].filter(id=>available.has(id)));
  jumpToPlotMatches=plotMatchIds.size>0;
  status.textContent=plotMatchIds.size?`Found plot evidence for ${plotMatchIds.size} of ${data.checked} checked.`:'No supporting plot evidence found. Showing the original results.';
  if(data.unchecked)status.textContent+=` Could not check ${data.unchecked} of ${data.checked+data.unchecked} candidates.`;
  if(plotMatchIds.size||previous.size)render();
 }catch(error){
  if(sequence===smartSequence)status.textContent=error.message;
 }finally{
  if(sequence===smartSequence)button.disabled=false;
 }
};
function resetPickExplanations(params=null){
 explanationParams=params;
 $('pick-explanations').hidden=!params;
 $('explain-picks').disabled=false;
 $('pick-explanation-status').textContent='';
 $('pick-explanation-list').replaceChildren();
}
$('explain-picks').onclick=async()=>{
 const params=explanationParams,sequence=smartSequence;
 if(!params)return;
 const button=$('explain-picks'), status=$('pick-explanation-status'), list=$('pick-explanation-list');
 button.disabled=true;status.textContent='Writing explanations…';list.replaceChildren();
 try{
  const {response,data}=await frameSearchResponse('/api/isearch?'+params,{method:'POST',headers:{'Content-Type':'application/json'},signal:smartController?.signal});
  if(sequence!==smartSequence)return;
  if(!response.ok)throw new Error(data.error||'Could not load explanations.');
  list.replaceChildren(...data.picks.map(({title,year,reason})=>{
   const row=el('li');row.append(el('strong',year?title+' ('+year+')':title),el('p',reason));return row;
  }));
  status.textContent=data.picks.length?'Explanations ready.':'No matches to explain.';
 }catch(error){
  if(sequence===smartSequence)status.textContent=error.message;
 }finally{
  if(sequence===smartSequence)button.disabled=false;
 }
};
function scheduleIntelligentSearch(){clearTimeout(smartTimer);smartSequence++;smartController?.abort();smartResults=[];smartPhase='searching';smartBusy=true;$('intelligent-status').hidden=false;$('intelligent-status').textContent='Updating matches for your filters…';render();smartTimer=setTimeout(runIntelligentSearch,350);}
async function runIntelligentSearch(){
 clearTimeout(smartTimer);smartController?.abort();const query=$('isearch').value.trim();if(!query){clearIntelligentSearch();return;}
 recentSearches.rememberIntelligent(query);
 const sequence=++smartSequence;smartController=new AbortController();smartBusy=true;smartResults=[];smartPhase='searching';
 $('intelligent-submit').disabled=true;$('intelligent-status').hidden=false;$('intelligent-status').textContent='Searching the catalogue…';render();
 try{
  const params=intelligentParams();
  const {response,data}=await frameSearchResponse('/api/isearch?'+params,{signal:smartController.signal});if(sequence!==smartSequence)return;if(!response.ok)throw new Error(data.error||'Intelligent search failed.');
  if(!Array.isArray(data.results))throw new Error('Invalid search response. Please try again.');
  smartResults=data.results;smartPhase='complete';
  resetPickExplanations(data.canExplain?params.toString():null);
  resetPlotMatches(data.canCheckPlots?params.toString():null);
  $('intelligent-status').textContent=(fallbackNote?fallbackNote+' ':'')+(data.translatedQuery?'Searched in English: “'+(data.interpretation?.corrections?.length?data.interpretation.searchQuery:data.translatedQuery)+'”. ':data.translationFailed?'Plot search understands English best, and translation is unavailable right now, so these results may not fit. ':data.interpretation?.corrections?.length?'Searching as: “'+data.interpretation.searchQuery+'”. ':'')+(data.interpretation?.person?(data.results.length?'Name matches in indexed titles, descriptions or credits. ':'No indexed title, description or credit matches this name with these filters. '):data.interpretation?.dialogue?(data.results.length?'Matches to quoted dialogue in indexed subtitles. ':'No matching dialogue in indexed subtitles with these filters. Try a longer quote or remove quotes to search the story. '):(data.results.length ? 'Closest matches by meaning. ' : 'No close matches in the current selection. '))+(data.interpretation?.countries?.length?'Country preference: '+data.interpretation.countries.join(', ')+'. ':'')+'Your filters apply; clear them to search more titles.'+(data.interpretation?.person?'':' Matches are suggestions, not confirmed scenes.');
  return sequence;
 }catch(error){if(sequence!==smartSequence||error.name==='AbortError')return;smartResults=[];smartPhase='error';$('intelligent-status').textContent=error.message;}
 finally{if(sequence===smartSequence){smartBusy=false;$('intelligent-submit').disabled=false;render();}}
}
function clearIntelligentSearch(redraw=true){clearTimeout(smartTimer);smartSequence++;smartController?.abort();smartResults=null;smartPhase='idle';smartBusy=false;resetPickExplanations();resetPlotMatches();resetIdentification();$('isearch').value='';$('intelligent-status').hidden=true;$('intelligent-submit').disabled=false;if(redraw)render();}
async function searchCatalogByPlot(){
 if(!$('isearch').value.trim()){$('isearch').focus();return;}
 return trackFrameActivity(async()=>{
  const sequence=await runIntelligentSearch();
  if(sequence===smartSequence&&plotParams===intelligentParams().toString())await $('check-plots').onclick();
 });
}
function switchFilmSearch(view){
 if(searchView===view)return;
 if(view==='description'){clearTimeout(smartTimer);smartSequence++;smartController?.abort();smartResults=null;smartPhase='idle';smartBusy=false;resetPickExplanations();resetPlotMatches();$('intelligent-status').hidden=true;}
 else resetIdentification();
 setIntelligentSearchOpen(view);render();
}
// When the AI cannot answer (daily limit, service down), the catalogue is searched by plot so the box never just fails.
function searchByPlotInstead(reason){
 fallbackNote=reason+' Showing the closest plot matches from the catalogue instead.';
 switchFilmSearch('catalog-plot');return searchCatalogByPlot();
}
function submitFilmSearch(){
 if(!searchView)return;
 fallbackNote='';
 const quoted=hasQuotedDialogue($('isearch').value),view=quoted||!canIdentify?'catalog-plot':'description';
 if(!quoted&&!canIdentify)fallbackNote='Title suggestions are unavailable right now. Showing the closest plot matches from the catalogue instead.';
 switchFilmSearch(view);
 return view==='description'?runFilmIdentification():searchCatalogByPlot();
}
$('intelligent-submit').onclick=submitFilmSearch;
$('intelligent-form').onsubmit=event=>{event.preventDefault();submitFilmSearch();};
$('intelligent-clear').onclick=()=>clearIntelligentSearch();
$('exclude-documentaries').addEventListener('change',()=>{render();if(smartResults||smartBusy)scheduleIntelligentSearch();});
$('exact-title').addEventListener('change',()=>{render();if(smartResults||smartBusy)scheduleIntelligentSearch();});
for(const id of ['isearch','max-ai-results']){
 $(id).addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submitFilmSearch();}});
}
$('max-ai-results').addEventListener('input',resetIdentification);
$('isearch').addEventListener('input',()=>{
 $('intelligent-clear').hidden=!$('isearch').value;
 resetIdentification();
 if(smartResults||smartBusy){if(!$('isearch').value.trim()){clearIntelligentSearch();return;}smartSequence++;smartController?.abort();smartResults=[];smartPhase='edited';smartBusy=false;$('intelligent-submit').disabled=false;$('intelligent-status').hidden=false;$('intelligent-status').textContent='Search again to update the results.';render();}
});

function updateLibraryTab(){
 const list=$('list').value;
 const active=searchView==='description'||searchView==='catalog-plot'?'description':!searchView&&['to-watch','recommendations','watched'].includes(list)?list:'browse';
 const headings={browse:'Find your next film.',description:'Find a film by description','to-watch':'Favorites',recommendations:'Recommendations',watched:'Watched'};
 $('library-heading').textContent=headings[active];
 document.title=active==='browse'&&!searchView?'Kino Lantern — Your movie library':'Kino Lantern — '+$('library-heading').textContent;
 for(const id of Object.keys(headings)){
  if(id===active)$('tab-'+id).setAttribute('aria-current','page');
  else $('tab-'+id).removeAttribute('aria-current');
 }
}
function setIntelligentSearchOpen(view) {
 searchView=view;
 const ai=view==='description',catalog=view==='catalog-plot';
 document.body.dataset.searchView=view||'';
 $('intelligent-form').hidden=!view;
 $('identify-film-controls').hidden=$('identify-film-output').hidden=!ai||!canIdentify;
 $('identify-unavailable').hidden=!ai||canIdentify;
 $('intelligent-help').hidden=!view;$('catalog-search-controls').hidden=true;
 for(const [id,mode] of [['mode-title',false],['mode-ai','description']]){
  if((view==='catalog-plot'?'description':view||false)===mode)$(id).setAttribute('aria-current','page');else $(id).removeAttribute('aria-current');
 }
 // The story search replaces the title box; keep the box if a title filter is still applied so it stays visible.
 $('title-search-row').hidden=catalog&&!$('search').value.trim();
 updateLibraryTab();
}

styles.forEach(style=>option($('style'),style.id,style.name));
function renderStyleDirectors(){
 const panel=$('style-directors'),style=styles.find(s=>s.id===$('style').value);panel.replaceChildren();panel.hidden=!style;if(!style)return;
 panel.append(el('p',style.description),el('p','Check directors to browse their films. Counts reflect your current filters and the style’s eligibility rules; the full career total appears when different. Individual films may belong to other styles.','style-note'));
 const selected=new Set(selectedStyleDirectors(style.id,styleSelection).map(directorKey));
 const counts=new Map(Object.entries(styleTotals));
 const actions=el('div',null,'style-actions');for(const [label,select] of [['Select all',true],['Clear selection',false]]){const button=el('button',label);button.type='button';button.onclick=()=>{styleSelection=select?'':'none';panel.querySelectorAll('input[type=checkbox]').forEach(box=>box.checked=select);updateStyleResults();};actions.append(button);}panel.append(actions);
 for(const [group,names] of style.groups){const field=el('fieldset'),legend=el('legend',group);field.append(legend);for(const name of names){const label=el('label'),box=el('input');box.type='checkbox';box.value=directorKey(name);box.checked=selected.has(box.value);const count=counts.get(box.value)||0;const countLabel=el('small',count+(count===1?' title':' titles'));countLabel.dataset.director=box.value;countLabel.dataset.total=String(count);const director=el('span',null,'style-director');const directorName=el('span',name);directorName.dataset.directorBio=name;director.append(directorName);const note=style.directorNotes?.[name];if(note){director.append(el('span',note[0],'style-director-note'),el('span','Representative film · '+note[1],'style-director-film'));}label.append(box,director,countLabel);box.onchange=()=>{const checked=[...panel.querySelectorAll('input:checked')].map(n=>n.value);styleSelection=checked.join(',')||'none';updateStyleResults();};field.append(label);}panel.append(field);}
 const links=el('p',null,'style-sources');links.append('Explore this cinema · ');for(const [name,url] of style.sources){const a=el('a',name+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a,' ');}panel.append(links);
}
function updateStyleResults(){render();if(smartResults||smartBusy)scheduleIntelligentSearch();}
$('style').onchange=()=>{styleSelection='';renderStyleDirectors();updateStyleResults();};

function updateStyleCounts(movies){
 const labels=$('style-directors').querySelectorAll('small[data-director]');if(!labels.length)return;
 const counts=new Map(Array.isArray(movies)?[]:Object.entries(movies));for(const movie of Array.isArray(movies)?movies:[])for(const key of new Set(directorNames(movie.director).map(directorKey)))counts.set(key,(counts.get(key)||0)+1);
 for(const label of labels){const count=counts.get(label.dataset.director)||0,total=Number(label.dataset.total);label.textContent=smartBusy?'Updating…':count===total?count+(count===1?' title':' titles'):count+' of '+total+' titles';label.title=count===total?'Titles matching your current filters':count+' match your current filters; '+total+' in the full catalogue';}
}

async function changeCatalogueList(){
 if(['to-watch','recommendations','watched'].includes($('list').value)){
  const kind={'to-watch':'watchlist',recommendations:'recommendations',watched:'watched'}[$('list').value];
  $('exclude-documentaries').checked=false;
  $('exact-title').checked=false;
  clearIntelligentSearch(false);styleSelection='';
  controls.filter(id=>!['list','sort','isearch'].includes(id)).forEach(id=>$(id).value='');
  renderStyleDirectors();
  document.querySelectorAll('[role=listbox]').forEach(node=>node.hidden=true);
  render();
  try{const saved=await json('/api/'+kind);const ids=new Set(saved.items.map(item=>item.movie_id));if(kind==='recommendations')recommendations=ids;else if(kind==='watched')watched=ids;else watchlist=new Set(saved.items.map(item=>item.movie_id));render();}
  catch(error){$('watch-status').hidden=false;$('watch-status').textContent='Could not refresh your private list. Showing the last loaded saved list.';}
 }else{render();if(smartResults||smartBusy)scheduleIntelligentSearch();}
}
$('list').addEventListener('change',changeCatalogueList);

// The title box looks only at titles, so a director's name typed there would otherwise lead nowhere.
async function suggestDirectors(query,sequence){
 const box=$('empty-directors');box.hidden=true;box.replaceChildren();if(query.length<3)return;
 let names;try{const response=await frameFetch('/api/people?'+new URLSearchParams({kind:'director',q:query}));if(!response.ok)return;names=(await response.json()).names.slice(0,4);}catch{return;}
 if(sequence!==browseSequence||!names.length)return;
 box.append(el('p','Looking for a director?'));
 for(const name of names){const button=el('button','Films by '+name);button.type='button';button.onclick=()=>browseDirector(name);box.append(button,' ');}
 box.hidden=false;
}

function browseDirector(name){
 navigation?.push();
 $('exclude-documentaries').checked=false;
 $('exact-title').checked=false;
 if($('details').open)$('details').close();
 openMovieId=null;clearIntelligentSearch(false);styleSelection='';
 setIntelligentSearchOpen(false);
 controls.forEach(id=>$(id).value=id==='sort'?'title':'');
 recentSearches.rememberName('director',name);
 $('director').value=name;
 document.querySelectorAll('[role=listbox]').forEach(node=>node.hidden=true);
 renderStyleDirectors();render();
 $('results').scrollIntoView({block:'center',behavior:'smooth'});
}
function directorLinks(movie,showAll=false){
 if(movie.director_scope==='series_episodes'&&!showAll)return el('p','Episode directors · whole-series credits','card-director');
 const group=el('p',null,'card-director'),names=displayDirectors(movie,directorLabels);
 if(!names.length){group.textContent='Director not listed';return group;}
 names.forEach((name,index)=>{if(index)group.append(', ');const link=el('a',name,'director-link');link.href='/?'+new URLSearchParams({director:name});link.dataset.directorBio=name;link.dataset.directorMovie=movie.id;link.onclick=event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();browseDirector(name);};group.append(link);});return group;
}

function renderSeriesOptions(list){
 const select=$('series');select.length=1;$('series-pill').hidden=!list.length;
 for(const {name,volumes} of list){option(select,name,volumes.length>1?name+' (all volumes)':name);for(const volume of volumes)option(select,volume,'\u2003'+volume.slice(name.length+2));}
}
function browseSeries(value){
 navigation?.push();
 if($('details').open)$('details').close();
 openMovieId=null;setIntelligentSearchOpen(false);reset();
 $('series').value=value;render();
 $('results').scrollIntoView({block:'center',behavior:'smooth'});
}
function seriesLinks(movie){
 const group=el('p',null,'film-series');
 movie.filmSeries.forEach((item,index)=>{
  if(index)group.append(el('br'));group.append('Film series: ');
  [[item.series,item.series],[item.label,item.volume]].forEach(([value,text],part)=>{if(part)group.append(' · ');const link=el('a',text,'director-link');link.href='/?'+new URLSearchParams({series:value});link.onclick=event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();browseSeries(value);};group.append(link);});
  group.append(' · «'+item.title+'»');
 });
 return group;
}
function browseActor(name){
 navigation?.push();
 $('exclude-documentaries').checked=false;
 $('exact-title').checked=false;
 if($('details').open)$('details').close();
 openMovieId=null;clearIntelligentSearch(false);styleSelection='';
 setIntelligentSearchOpen(false);
 controls.forEach(id=>$(id).value=id==='sort'?'title':'');
 recentSearches.rememberName('actor',name);
 $('actor').value=name;
 document.querySelectorAll('[role=listbox]').forEach(node=>node.hidden=true);
 renderStyleDirectors();render();
 $('results').scrollIntoView({block:'center',behavior:'smooth'});
}
function actorLinks(movie){
 const group=el('p',null,'card-director'),names=displayActors(movie,actorLabels);
 if(!names.length){group.textContent='Cast not listed';return group;}
 names.forEach((name,index)=>{if(index)group.append(', ');const link=el('a',name,'director-link actor-link');link.href='/?'+new URLSearchParams({actor:name});link.title='Films and series in Kino Lantern featuring '+name;link.onclick=event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();browseActor(name);};group.append(link);});return group;
}

const providerDescriptions={
 hbo_max:'US HBO Max subscription films and series. Availability supplied by JustWatch via TMDB. Amazon Channel and Cinemax subscriptions are excluded.',
 tubi:'Free films with advertisements. Kino Lantern currently includes Tubi’s Russian-language film selection available in the US. Check the playback page for available audio and subtitles.',
 henri:'Free films from the Cinémathèque française. Rare cinema, restored classics, shorts and documentaries. Subtitle availability varies; regional playback is not individually verified.',
 prime_video:'US Prime Video and Amazon Video catalogue. Included-with-Prime, rent, buy and extra-channel subscriptions are separate access options. Availability supplied by JustWatch via TMDB.',
 netflix:'Netflix US films added when no match was found in your library. Availability supplied by JustWatch via TMDB.',
 hulu:'US Hulu subscription films and series. Availability supplied by JustWatch via TMDB; Hulu Live TV and premium add-ons are outside this catalogue.',
 azbyka:'Russian-language film and series catalogue with published viewing links. Audio languages, subtitles and regional availability vary by title.',
 britbox:'British mysteries, crime, drama, comedy and documentaries. US catalogue; films and series are labelled separately.',
 ovid:'Independent documentaries, arthouse and world cinema. The catalogue includes films and series; availability varies by title and region.',
 mosfilm:'Official Mosfilm online cinema: Soviet and Russian films with links to studio-published players. Original Russian metadata; subtitles and regional access vary by film.',
 '35mm':'Polish cinema, documentaries, animation and archival newsreels from WFDiF.',
 arrow:'Cult cinema, horror and classic and contemporary genre films.',
 bfi_classics:'Classic and independent British and world cinema curated by the British Film Institute. This catalogue covers the US service.',
 criterion:'Curated classic and contemporary cinema, filmmaker retrospectives and special features.',
 dafilms:'Documentary and independent cinema. This catalogue covers the Americas selection.',
 filmin_pt:'Portuguese streaming service with films, series and short films.',
 izzy:'Israeli films, television series and documentaries.',
 kino:'Kino Lorber arthouse films, international and independent features, restored classics and documentaries.',
 kanopy:'Free streaming with a card from a participating US library or university. Kino Lantern lists a small hand-picked selection, not the full Kanopy catalogue.',
 klassiki:'Cinema from Eastern Europe, the Caucasus and Central Asia.',
 mhz_choice:'International television, especially crime, mystery and drama series, alongside films.',
 mubi:'Hand-picked international cinema, from established filmmakers to emerging voices.'
};
let allProviders=[];
// Abroad the US-only catalogues lose their "US" label (they are matched against that country's services) and Hulu,
// which does not exist there, is left out.
function renderProviderOptions(providers){
 allProviders=[...providers];const region=$('region').value;
 providerList=allProviders.filter(p=>!region||p.id!=='hulu').map(p=>region&&usTmdbProviders[p.id]?{...p,name:p.name.replace(/ US$/,'')}:p).sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'}));
 const panel=$('provider-options');panel.replaceChildren();
 for(const provider of providerList){const row=el('div',null,'provider-option'),label=el('label'),box=el('input');box.type='checkbox';box.value=provider.id;box.dataset.provider=provider.id;label.append(box,el('span',provider.name));
 const info=el('button','ⓘ','provider-info');info.type='button';info.setAttribute('aria-label','About '+provider.name);info.setAttribute('aria-expanded','false');const tip=el('span',null,'provider-tip');tip.id='provider-tip-'+provider.id;info.setAttribute('aria-controls',tip.id);info.setAttribute('aria-describedby',tip.id);tip.append(el('span',$('region').value&&usTmdbProviders[provider.id]?provider.name+' titles available in '+regionNames[$('region').value]+', from JustWatch via TMDB.':(provider.description||providerDescriptions[provider.id]||'Streaming film catalogue.')+' Availability varies by title and region.'));
 const url=safeUrl(provider.website);if(url){const link=el('a','Visit provider ↗');link.href=url;link.target='_blank';link.rel='noopener noreferrer';tip.append(link);}
 info.onclick=()=>{const open=info.getAttribute('aria-expanded')!=='true';document.querySelectorAll('.provider-info').forEach(n=>n.setAttribute('aria-expanded','false'));info.setAttribute('aria-expanded',String(open));};
 row.append(label,info,tip);panel.append(row);box.onchange=()=>{$('provider').value=[...panel.querySelectorAll('input:checked')].map(n=>n.value).join(',')||'none';render();if(smartResults||smartBusy)scheduleIntelligentSearch();};
 }
 syncProviderOptions();
}
function syncProviderOptions(){const value=$('provider').value,ids=new Set(value?providerIds(value):providerList.map(p=>p.id));$('provider-summary').textContent=value==='none'?'No providers':ids.size===providerList.length?'All providers':providerList.filter(p=>ids.has(p.id)).map(p=>p.name).join(' · ');document.querySelectorAll('#provider-options input').forEach(box=>box.checked=ids.has(box.value));}
function selectProviders(all){$('provider').value=all?providerList.map(p=>p.id).join(','):'none';syncProviderOptions();render();if(smartResults||smartBusy)scheduleIntelligentSearch();}
$('provider-all').onclick=()=>selectProviders(true);
$('provider-none').onclick=()=>selectProviders(false);
document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.provider-info').forEach(n=>n.setAttribute('aria-expanded','false'));});

// Preserve view nodes, including similar-film controls and results, across drill-downs.
function captureView(){
 const properties={};for(const id of ['results','load-more','empty','reset','error','error-message','intelligent-status','intelligent-clear','intelligent-submit','intelligent-form','film-catalog-results','categorize-results','watch-status']){const node=$(id);properties[id]={hidden:node.hidden,disabled:node.disabled};if(!['empty','intelligent-form','film-catalog-results','error'].includes(id))properties[id].text=node.textContent;}
 const identificationResults=[...$('identify-film-results').childNodes];
 const identificationPending=identifyBusy&&!identificationResults.length;
 return {values:Object.fromEntries(controls.map(id=>[id,$(id).value])),checks:[$('exclude-documentaries').checked,$('exact-title').checked],drawer:document.querySelector('.filter-drawer').open,
  searchView,identificationResults,identifySignature:identificationPending?'':identifySignature,identificationStatus:identificationPending?'':$('identify-film-status').textContent,identificationLimit:$('max-ai-results').value,
  grid:[...$('grid').childNodes],plotGrid:[...$('plot-grid').childNodes],plotParams,plotMatchIds,plotExtras,plotStatus:$('plot-check-status').textContent,styleNodes:[...$('style-directors').childNodes],styleHidden:$('style-directors').hidden,details:[...$('detail-content').childNodes],detailsOpen:$('details').open,detailScroll:$('details').scrollTop,detailLoading:!!$('detail-content').querySelector('.detail-loading'),
  categoriesOpen:$('categories-dialog').open,categoriesNodes:[...$('categories-content').childNodes],categoriesScroll:$('categories-dialog').scrollTop,
  properties,explanationParams,explanations:[...$('pick-explanation-list').childNodes],emptyTitle:$('empty').querySelector('h3').textContent,emptyText:$('empty').querySelector('p').textContent,
  catalogue,visibleLimit,lastResultQuery,lastResultTotal,smartResults,smartPhase,smartBusy,styleSelection,similarityModePreference,openMovieId,detailRequest,detailTrail:detailHistory.snapshot(),scroll:window.scrollY,focus:document.activeElement,
  pendingBrowse:$('results').textContent==='Loading titles…',pendingMore:catalogue.length>0};
}
function restoreView(view){
 resetIdentification();
 restoringView=true;clearTimeout(browseTimer);browseController?.abort();browseSequence++;clearTimeout(smartTimer);smartController?.abort();smartSequence++;similarController?.abort();similarController=null;
 for(const [id,value]of Object.entries(view.values))$(id).value=value;
 identifySignature=view.identifySignature;
 $('max-ai-results').value=view.identificationLimit;
 $('identify-film-status').textContent=view.identificationStatus;
 $('identify-film-results').replaceChildren(...view.identificationResults);
 [$('exclude-documentaries').checked,$('exact-title').checked]=view.checks;document.querySelector('.filter-drawer').open=view.drawer;
 ({catalogue,visibleLimit,lastResultQuery,lastResultTotal,smartResults,smartPhase,smartBusy,styleSelection,similarityModePreference,openMovieId,detailRequest}=view);
 smartController=null;resetPickExplanations(view.explanationParams);
 resetPlotMatches(view.plotParams);plotMatchIds=view.plotMatchIds;plotExtras=view.plotExtras;
 $('plot-check-status').textContent=view.plotStatus;
 $('plot-grid').replaceChildren(...view.plotGrid);
 $('pick-explanation-list').replaceChildren(...view.explanations);
 detailHistory.restore(view.detailTrail);$('grid').replaceChildren(...view.grid);$('style-directors').replaceChildren(...view.styleNodes);$('style-directors').hidden=view.styleHidden;$('detail-content').replaceChildren(...view.details);
 updatePlotSections();
 for(const [id,props]of Object.entries(view.properties)){const node=$(id);node.hidden=props.hidden;if(props.disabled!==undefined)node.disabled=props.disabled;if(props.text!==undefined)node.textContent=props.text;}
 $('empty-directors').hidden=true;$('empty-directors').replaceChildren();
 $('empty').querySelector('h3').textContent=view.emptyTitle;$('empty').querySelector('p').textContent=view.emptyText;
 if(view.detailsOpen){if(!$('details').open)$('details').showModal();}else if($('details').open)$('details').close();
 $('categories-content').replaceChildren(...view.categoriesNodes);if(view.categoriesOpen){if(!$('categories-dialog').open)$('categories-dialog').showModal();}else if($('categories-dialog').open)$('categories-dialog').close();
 $('sort').options[0].textContent=smartResults?'Best match':'Title A–Z';setIntelligentSearchOpen(view.searchView);syncProviderOptions();updateDetailCloseButton();document.querySelectorAll('[role=listbox]').forEach(node=>node.hidden=true);document.querySelectorAll('.watchlist-button').forEach(updateWatchButton);updateFilterChips();
 restoringView=false;requestAnimationFrame(()=>{window.scrollTo(0,view.scroll);$('details').scrollTop=view.detailScroll;$('categories-dialog').scrollTop=view.categoriesScroll;if(view.focus?.isConnected)view.focus.focus({preventScroll:true});});
 if(view.smartBusy)runIntelligentSearch();else if(view.pendingBrowse)render(view.pendingMore,0);
 if(view.detailsOpen&&view.detailLoading)showDetails(view.openMovieId,{restoring:true});else $('detail-content').querySelectorAll('.similar-films').forEach(section=>section.resumePending?.());
}
function initializeViewNavigation(){
 const back=el('button','← Back','text-button catalogue-back');back.type='button';back.hidden=true;back.onclick=()=>navigation.back();$('results').parentElement.insertBefore(back,$('results'));
 navigation=createViewHistory({history,location,events:window,capture:captureView,restore:restoreView,onChange:canGoBack=>{back.hidden=!canGoBack;}});
 window.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('details').open&&!$('categories-dialog').open&&!event.defaultPrevented&&navigation.canGoBack){event.preventDefault();navigation.back();}});
}

$('region').addEventListener('change',()=>{try{localStorage.setItem('kl-region',$('region').value);}catch{}
 if(providerIds($('provider').value).includes('hulu')&&$('region').value)$('provider').value=providerIds($('provider').value).filter(id=>id!=='hulu').join(',')||'none';
 renderProviderOptions(allProviders);render();if(smartResults||smartBusy)scheduleIntelligentSearch();if(openMovieId!=null&&$('details').open)showDetails(openMovieId,{restoring:true});});
