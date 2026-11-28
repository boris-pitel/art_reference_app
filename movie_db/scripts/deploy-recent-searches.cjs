const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const css=fs.readFileSync('public/style.css','utf8');
const payload={module:fs.readFileSync('public/recent-searches.js','utf8'),css:css.slice(css.indexOf('\n.title-search{flex-wrap:wrap}'))};
const script=`set -eu
cd /Users/dpitel/FrameTrial-20261124/app
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync} from 'node:fs';
const payload=JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(payload)).toString('base64')}','base64').toString());
let app=readFileSync('public/app.js','utf8'),server=readFileSync('server.js','utf8'),css=readFileSync('public/style.css','utf8');
function replace(text,from,to){if(!text.includes(from))throw Error('Live source changed: '+from.slice(0,60));return text.replace(from,to);}
if(!app.includes("import {setupRecentSearches}")){
 app=replace(app,"import {setupPeopleHints} from './people-hints.js';","import {setupPeopleHints} from './people-hints.js';\\nimport {setupRecentSearches} from './recent-searches.js';");
 app=replace(app,"const $ = id => document.getElementById(id);","const $ = id => document.getElementById(id);\\nconst recentSearches=setupRecentSearches({titleInput:$('search'),intelligentInput:$('isearch'),onTitle:()=>{render();if(smartResults||smartBusy)scheduleIntelligentSearch();},onIntelligent:()=>runIntelligentSearch()});");
 app=replace(app,"const data=await json('/api/auth/session');if(data.mode==='cloudflare')return;","const data=await json('/api/auth/session');recentSearches.setScope(data.user?.email);if(data.mode==='cloudflare')return;");
 app=replace(app,"catalogueTotal=data.catalogueTotal;","catalogueTotal=data.catalogueTotal;\\n if(!more&&request.get('search'))recentSearches.rememberTitle(request.get('search'));");
 app=replace(app,"if(!query){clearIntelligentSearch();return;}","if(!query){clearIntelligentSearch();return;}\\n recentSearches.rememberIntelligent(query);");
}
if(!server.includes("'/recent-searches.js':"))server=replace(server,"'/people-hints.js':['people-hints.js','text/javascript'],","'/people-hints.js':['people-hints.js','text/javascript'], '/recent-searches.js':['recent-searches.js','text/javascript'],");
if(!css.includes('.recent-search-panel'))css+=payload.css;
const backup='../recent-searches-before-'+Date.now();mkdirSync(backup);
for(const file of ['public/app.js','public/style.css','server.js'])copyFileSync(file,backup+'/'+file.replaceAll('/','-'));
writeFileSync('public/recent-searches.js',payload.module);writeFileSync('public/style.css',css);writeFileSync('public/app.js',app);writeFileSync('server.js',server);
console.log('Published recent-search menus; previous files saved.');
JS
../runtime/node-v22.23.2-darwin-x64/bin/node --check public/app.js
../runtime/node-v22.23.2-darwin-x64/bin/node --check public/recent-searches.js
../runtime/node-v22.23.2-darwin-x64/bin/node --check server.js
launchctl kickstart -k gui/$(id -u)/org.frame.migration.catalogue
sleep 2
../runtime/node-v22.23.2-darwin-x64/bin/node --input-type=module <<'JS'
import assert from 'node:assert/strict';
for(let i=0;i<10;i++){try{const r=await fetch('http://127.0.0.1:4318/recent-searches.js');assert.equal(r.status,200);assert.ok((await r.text()).includes('setupRecentSearches'));break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,1000));}}
const r=await fetch('http://127.0.0.1:4318/app.js');assert.ok((await r.text()).includes('recentSearches.rememberIntelligent(query)'));
console.log('Live recent-search module and application verified.');
JS
`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
