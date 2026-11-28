const api='https://api.opensubtitles.com/api/v1/';
const downloadHosts=new Set(['www.opensubtitles.com','dl.opensubtitles.com','vip.opensubtitles.com']);
const oversizedSubtitle=()=>Object.assign(new Error('Subtitle file exceeds 2 MB'),{code:'SUBTITLE_FILE_TOO_LARGE'});
export async function readSubtitleCandidate(read,fileId){
  try{return await read(fileId);}catch(error){
    if(['SUBTITLE_FILE_UNAVAILABLE','SUBTITLE_FILE_TOO_LARGE','ERR_ENCODING_INVALID_ENCODED_DATA'].includes(error.code))return null;
    throw error;
  }
}
export function rankSubtitles(results,film){
  const id=Number(film.tmdbId.split(':')[1]);
  return (results||[]).filter(row=>{
    const a=row.attributes,f=a?.feature_details;
    return row.type==='subtitle'&&a.language==='en'&&a.ai_translated===false&&a.machine_translated===false&&
      a.foreign_parts_only===false&&Number(a.nb_cd)===1&&a.files?.length===1&&
      Number.isSafeInteger(a.files[0].file_id)&&a.files[0].file_id>0&&
      f?.feature_type==='Movie'&&Number(f.tmdb_id)===id&&Number(f.year)===film.year&&
      !/\b(?:asr|auto[- ]?generated|speech recognition|machine[- ]?translated)\b/i.test(`${a.release||''} ${a.comments||''}`)&&
      /^https:\/\/www\.opensubtitles\.com\/en\/subtitles\//.test(a.url||'');
  }).sort((a,b)=>Number(b.attributes.from_trusted)-Number(a.attributes.from_trusted)||
    Number(b.attributes.ratings)-Number(a.attributes.ratings)||Number(b.attributes.download_count)-Number(a.attributes.download_count));
}
export function selectSubtitle(results,film){
  return rankSubtitles(results,film)[0]||null;
}
export function createOpenSubtitlesClient({apiKey,userAgent,fetchImpl=fetch,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  if(!apiKey||!userAgent)throw new Error('OpenSubtitles API key and application User-Agent are required');
  let lastRequest=0,remaining=null;
  async function request(path,body){
    const delay=300-(Date.now()-lastRequest);if(delay>0)await pause(delay);lastRequest=Date.now();
    let response,url=new URL(api+path);
    for(let hop=0;hop<5;hop++){
      if(url.origin!==new URL(api).origin||!url.pathname.startsWith('/api/v1/'))throw new Error('Unexpected API redirect destination');
      try{response=await fetchImpl(url.href,{method:body?'POST':'GET',redirect:'manual',headers:{'Api-Key':apiKey,'User-Agent':userAgent,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});}catch{throw new Error('OpenSubtitles API connection failed; no automatic download retry was made');}
      if(![301,302,303,307,308].includes(response.status))break;
      if(body)throw new Error('Unexpected redirect on a quota-consuming API request');
      const location=response.headers.get('location');await response.body?.cancel();
      if(!location)throw new Error('API redirect has no destination');url=new URL(location,url);
      if(hop===4)throw new Error('Too many API redirects');
    }
    if(!response.ok){
      let detail;
      if(response.status===406&&path==='download'){
        detail=await response.json().catch(()=>null);
        if(detail?.message==='Invalid file_id')throw Object.assign(new Error('OpenSubtitles rejected the subtitle file ID'),{code:'SUBTITLE_FILE_UNAVAILABLE'});
      }
      const retryAfter=response.headers.get('retry-after');
      const retryAfterMs=retryAfter===null?undefined:/^\d+(?:\.\d+)?$/.test(retryAfter)?Number(retryAfter)*1000:Math.max(0,Date.parse(retryAfter)-Date.now());
      throw Object.assign(new Error(response.status===429?'OpenSubtitles rate limit reached; retry later':response.status===406?'OpenSubtitles download quota exhausted':`OpenSubtitles API returned HTTP ${response.status}`),
        {status:response.status,...(Number.isFinite(retryAfterMs)?{retryAfterMs}:{}),...(detail?.reset_time_utc?{resetTime:detail.reset_time_utc}:{})});
    }
    const data=await response.json();if(Number.isFinite(data.remaining))remaining=data.remaining;return data;
  }
  return {
    get remaining(){return remaining;},
    async search(film,{page=1}={}){
      if(!/^movie:[1-9]\d*$/.test(film.tmdbId))throw new Error('Verified TMDb film identity required');
      const params=new URLSearchParams({ai_translated:'exclude',foreign_parts_only:'exclude',languages:'en',machine_translated:'exclude',order_by:'download_count',order_direction:'desc',tmdb_id:film.tmdbId.split(':')[1],type:'movie'});
      if(page>1)params.set('page',String(page));
      return request('subtitles?'+params);
    },
    async download(fileId){
      if(!Number.isSafeInteger(fileId)||fileId<1)throw new Error('Invalid subtitle file ID');
      if(remaining===0)throw Object.assign(new Error('OpenSubtitles download quota exhausted'),{status:406});
      const data=await request('download',{file_id:fileId});
      return {text:await this.downloadLink(data.link),quota:{remaining:data.remaining,requests:data.requests,resetTime:data.reset_time_utc}};
    },
    async downloadLink(link){
      let response;
      for(let hop=0;hop<5;hop++){
        let url;try{url=new URL(link);}catch{throw new Error('Invalid subtitle download URL');}
        if(url.protocol!=='https:'||url.username||url.password||!downloadHosts.has(url.hostname))throw new Error('Unexpected subtitle download host');
        try{response=await fetchImpl(url.href,{redirect:'manual',signal:AbortSignal.timeout(30000)});}catch{throw new Error('Subtitle file download failed; retry the cached job later');}
        if(![301,302,303,307,308].includes(response.status))break;
        const location=response.headers.get('location');await response.body?.cancel();
        if(!location)throw new Error('Subtitle redirect has no destination');link=new URL(location,url).href;
        if(hop===4)throw new Error('Too many subtitle redirects');
      }
      if(!response.ok){
        const error=new Error(`Subtitle file returned HTTP ${response.status}`);
        if([404,410].includes(response.status))error.code='SUBTITLE_FILE_UNAVAILABLE';
        throw error;
      }
      if(Number(response.headers.get('content-length'))>2_000_000){await response.body?.cancel();throw oversizedSubtitle();}
      const chunks=[];let size=0;
      for await(const chunk of response.body){size+=chunk.length;if(size>2_000_000)throw oversizedSubtitle();chunks.push(chunk);}
      return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
    },
  };
}
