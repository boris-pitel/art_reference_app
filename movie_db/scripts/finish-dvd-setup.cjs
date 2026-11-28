const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=path.join(root,'public/admin.html');let text=fs.readFileSync(html,'utf8');if(!text.includes('data-view="dvds"'))text=text.replace('<a href="/downloads">','<a href="#dvds" data-view="dvds">DVD preparation</a><a href="/downloads">');fs.writeFileSync(html,text);
const report=JSON.parse(fs.readFileSync(path.join(root,'output/dvd-preparation-audit.json'),'utf8'));const dir=path.join(root,'data/dvd-preparation');fs.mkdirSync(dir,{recursive:true});
for(const film of report.films){const target=path.join(dir,'status-'+film.id+'.json');if(fs.existsSync(target))continue;fs.writeFileSync(target,JSON.stringify({fileId:film.id,title:film.title,state:film.state==='prepared'?'checked':'needs-review',reason:film.reason,languages:[...new Set(Object.values(film.labels||{}))],parts:film.parts,checkedAt:report.startedAt}));}
console.log('DVD review navigation and '+report.films.length+' audit statuses prepared.');
