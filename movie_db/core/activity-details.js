// Describes a request for the admin User activity log: what was asked for, from which device, and how it went.
const clip=(value,length=500)=>{const text=String(value??'');return text.length>length?text.slice(0,length)+'…':text;};

export function describeDevice(userAgent=''){
 const ua=String(userAgent);
 const browser=/\bSilk\//.test(ua)?'Amazon Silk':/\bEdg\//.test(ua)?'Microsoft Edge':/\bOPR\//.test(ua)?'Opera':/\bSamsungBrowser\//.test(ua)?'Samsung Internet':/\bFirefox\//.test(ua)?'Firefox':/\bCrKey\b/.test(ua)?'Chromecast':/\bChrome\//.test(ua)?'Chrome':/\bSafari\//.test(ua)&&/\bVersion\//.test(ua)?'Safari':ua?'Other browser':'Unknown';
 const os=/\bAFT\w*/.test(ua)?'Fire TV':/\b(?:SMART-TV|Tizen)\b/i.test(ua)?'Samsung TV':/\bWeb0S\b/i.test(ua)?'LG TV':/\biPhone\b/.test(ua)?'iPhone':/\biPad\b/.test(ua)?'iPad':/\bAndroid\b/.test(ua)?'Android':/\bWindows\b/.test(ua)?'Windows':/\bMac OS X\b/.test(ua)?'Mac':/\bCrOS\b/.test(ua)?'ChromeOS':/\bLinux\b/.test(ua)?'Linux':'Unknown';
 return {browser,os,userAgent:clip(ua,400)};
}

// The page the action came from, as a path on this site only.
function sourcePage(req){
 const referer=req.headers?.referer;if(!referer)return null;
 try{const url=new URL(referer),host=req.headers.host;if(host&&url.host!==host)return null;return clip(url.pathname+url.search,600);}catch{return null;}
}

export function requestDetails(req,url){
 const query={};for(const [key,value] of url?.searchParams??[])query[key]=clip(value);
 return {method:req.method,path:url?.pathname??null,query,page:sourcePage(req),device:describeDevice(req.headers?.['user-agent'])};
}

// Finds the film an action was about, from its API path.
export function movieFromPath(db,pathname=''){
 const match=/^\/api\/(?:movies|watchlist|recommendations|watched)\/(\d+)(?:\/|$)/.exec(pathname)||/^\/api\/categories\/\d+\/movies\/(\d+)/.exec(pathname);
 if(!match)return null;
 const row=db.prepare('SELECT id,title,year FROM movies WHERE id=?').get(Number(match[1]));
 return row?{id:row.id,title:row.title,year:row.year}:{id:Number(match[1])};
}

// A safe copy of a request body: no secrets, long text and lists shortened.
export function summarizeBody(body,depth=0){
 if(body==null||depth>3)return body==null?null:'…';
 if(typeof body==='string')return clip(body,1000);
 if(typeof body!=='object')return body;
 if(Array.isArray(body))return body.slice(0,50).map(item=>summarizeBody(item,depth+1)).concat(body.length>50?[`…and ${body.length-50} more`]:[]);
 const out={};for(const [key,value] of Object.entries(body).slice(0,40)){if(/pass|token|secret|cookie|authori[sz]ation|api.?key/i.test(key))continue;out[key]=summarizeBody(value,depth+1);}
 return out;
}

export function moviesById(db,ids){
 const list=[...new Set((Array.isArray(ids)?ids:[]).map(Number).filter(Number.isSafeInteger))].slice(0,20);
 return list.map(id=>{const row=db.prepare('SELECT id,title,year FROM movies WHERE id=?').get(id);return row?{id:row.id,title:row.title,year:row.year}:{id};});
}
