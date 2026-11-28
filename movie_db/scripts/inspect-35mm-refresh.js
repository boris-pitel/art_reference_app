import {writeFile} from 'node:fs/promises';
const url='https://35mm.online/en/vod/feature-films/1968-happy-new-year';
for(const endpoint of ['content','content/Meta']){
 const r=await fetch('https://cms.35mm.online/umbraco/api/'+endpoint,{headers:{'x-origin-url':url,'x-language':'en-us'},signal:AbortSignal.timeout(45000)});
 const d=await r.json();await writeFile('output/35mm-failed-'+endpoint.replace('/','-')+'.json',JSON.stringify(d,null,2));console.log(JSON.stringify({endpoint,http:r.status,statusCode:d.statusCode,culture:d.culture,keys:Object.keys(d),contentKeys:d.content?Object.keys(d.content):[],message:d.message}));
}
