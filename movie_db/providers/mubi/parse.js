export function pageData(html) {
  const value=/<script\b(?=[^>]*\bid="__NEXT_DATA__")[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if(!value)throw new Error('Missing MUBI public page data');
  const data=JSON.parse(value);
  const country=data.props?.initialState?.appState?.httpContext?.['Client-Country'];
  if(country!=='US')throw new Error(`Expected observed US region, received ${country || 'unknown'}`);
  return data.props.pageProps;
}
export function subscriptionLive(film,now=Date.now()) {
  const c=film.consumable;
  if(!c||c.film_id!==film.id||c.availability!=='live'||!c.offered?.some(o=>o.type==='catalogue'))return false;
  const start=Date.parse(c.available_at),end=Date.parse(c.availability_ends_at);
  return (!c.available_at || Number.isFinite(start)&&start<=now) && (!c.availability_ends_at || Number.isFinite(end)&&end>now);
}
export function normalizeFilm(film,sourceUrl,checkedAt) {
  if(!Number.isInteger(film.id)||!film.slug||!film.title||film.episode||film.series)throw new Error('Expected standalone MUBI film');
  const watchUrl=`https://mubi.com/en/films/${encodeURIComponent(film.slug)}`;
  const playback=film.consumable?.playback_languages;
  const seconds=Number.isInteger(playback?.media_options?.duration)&&playback.media_options.duration>0 ? playback.media_options.duration : null;
  const live=subscriptionLive(film,Date.parse(checkedAt));
  return {
    providerId:'mubi',providerMovieId:String(film.id),title:film.title,year:film.year||null,
    director:film.directors?.map(d=>d.name).filter(Boolean).join(', ')||null,
    country:film.historic_countries?.join(' / ')||null,cast:null,
    genres:film.genres||null,spokenLanguages:playback?.audio_options||null,
    subtitles:playback?.subtitle_options?.join(', ')||null,languageSubtitles:null,
    durationSeconds:seconds,runtimeMinutes:film.duration||null,
    description:film.short_synopsis||null,posterUrl:film.still_url||film.stills?.retina||null,
    watchUrl,sourceUrl,checkedAt,detailsStatus:live?'ok':film.consumable?.availability==='upcoming'?'upcoming':'no_current_subscription_offer',
    offers:live?[{countryCode:'US',accessType:'subscription',url:watchUrl}]:[],
    rawSource:{country:'US',film}
  };
}
export async function fetchCatalogue(getPage,report=()=>{}){
  const films=[],excluded=[],ids=new Set();let total=null,pages=null,page=1;
  while(true){
    const result=await getPage(page),p=result.data,meta=p.initialResultsPage?.meta,items=p.initialResultsPage?.results;
    // Current Browse responses omit the former initialSortId/initialPageNum.
    // Validate the final response URL and advertised sort options for that shape.
    const url=new URL(result.url),newShape=p.initialSortId==null&&p.initialPageNum==null;
    const verifiedRoute=url.origin==='https://mubi.com'&&url.pathname==='/en/browse'&&url.searchParams.get('sort')==='alphabetical'&&url.searchParams.get('page')===String(page)&&p.sorting?.sort_options?.some(o=>o.id==='alphabetical');
    if((newShape?!verifiedRoute:p.initialSortId!=='alphabetical'||p.initialPageNum!==page)||!Array.isArray(items)||!items.length||!meta||meta.current_page!==page||!Number.isInteger(meta.total_count)||!Number.isInteger(meta.total_pages))throw new Error('Invalid MUBI catalogue pagination');
    if(total!=null&&(meta.total_count!==total||meta.total_pages!==pages))throw new Error('MUBI catalogue changed during collection; retry');
    total=meta.total_count;pages=meta.total_pages;
    if(pages<1||pages>500)throw new Error('Unexpected catalogue size');
    for(const film of items){
      if(!Number.isInteger(film.id)||ids.has(film.id))throw new Error('Invalid or duplicate MUBI ID');
      ids.add(film.id);
      if(film.episode||film.series)excluded.push({id:film.id,title:film.title,series:film.series?.title,reason:'series/episode'});
      else films.push({film,sourceUrl:result.url,checkedAt:result.checkedAt});
    }
    report(page,pages,ids.size,total);
    if(page===pages){if(meta.next_page!=null)throw new Error('Unexpected next page');break;}
    if(meta.next_page!==page+1)throw new Error('Missing MUBI next page');
    page++;
  }
  if(ids.size!==total)throw new Error(`Incomplete MUBI catalogue: ${ids.size}/${total}`);
  return {region:'US',complete:true,totalEntries:total,totalPages:pages,films,excluded,collectedAt:new Date().toISOString()};
}
