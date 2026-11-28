import {readFile,writeFile} from 'node:fs/promises';
const root='output/russian-film-hub',report=JSON.parse(await readFile(root+'/comparison.json','utf8'));
const wanted=['How I Ended This Summer','Three Comrades','Battery Number One','The Monk and the Demon','Elephant','Paradise','The Find'];
const results=[];
for(const title of wanted){const film=report.rows.find(r=>r.title===title);if(!film)continue;
 const link=film.links.find(l=>l.cells[1]==='Tubi')||film.links.find(l=>l.cells[1]==='YouTube')||film.links[0];if(!link)continue;
 try{const r=await fetch(link.href,{redirect:'manual',signal:AbortSignal.timeout(20000)});const location=r.headers.get('location');
  results.push({title,originalTitle:film.originalTitle,source:film.url,listedProvider:link.cells[1],listedLanguage:link.cells[2],status:r.status,target:location,body:location?undefined:(await r.text()).slice(0,200)});
 }catch(e){results.push({title,error:e.message});}
 await new Promise(r=>setTimeout(r,1500));
}
await writeFile(root+'/watch-link-checks.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
