import {writeFile} from 'node:fs/promises';
import {pageData} from '../providers/mubi/parse.js';
const r=await fetch('https://mubi.com/en/browse?sort=alphabetical&page=1');
const html=await r.text(),d=pageData(html);
await writeFile('output/mubi-current-page.json',JSON.stringify(d,null,2));
console.log(JSON.stringify({url:r.url,keys:Object.keys(d),sort:d.initialSortId,page:d.initialPageNum,meta:d.initialResultsPage?.meta,count:d.initialResultsPage?.results?.length,sample:d.initialResultsPage?.results?.[0]}));
