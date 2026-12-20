const $=id=>document.getElementById(id),node=(tag,text,className)=>{const item=document.createElement(tag);if(text!=null)item.textContent=text;if(className)item.className=className;return item;};
const titles={overview:'Overview',users:'Users & membership',activity:'User activity',searches:'Search history',imports:'Subtitle imports',playback:'Playback history',dvds:'DVD preparation',audit:'Admin audit log'};
const kinds={'sign-in':'Signed in','sign-out':'Signed out',browse:'Browsed the catalogue','describe-film':'Described a film','story-search':'I-search','similar-films':'Found similar films','watchlist-change':'Updated Favorites','watched-change':'Updated Watched','friend-change':'Updated Friends','category-change':'Updated categories','download-management':'Managed downloads','recommendation-change':'Updated recommendations','recommendation-email':'Emailed a recommendation','critic-search':'Searched for reviews'};
const states={'quota-reached':'Waiting for daily quota',importing:'Importing subtitles',indexing:'Building search index',complete:'Import complete',starting:'Starting',publishing:'Publishing search index',running:'Importing subtitles',stopped:'Stopped'};
const date=value=>value?new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'Not recorded';
const number=value=>Number(value||0).toLocaleString();
let current='overview',busy=false,queued=false,pendingEmail=null,userSequence=0;
let searchCursor=0,nextSearchCursor=null;
const searchKinds={catalogue:'Catalogue',describe:'Describe a film',isearch:'I-search',dialogue:'Quoted dialogue',similar:'Find similar'};
const filterNames={exactTitle:'Exact title',director:'Director',actor:'Actor',author:'Based on works by',provider:'Provider',type:'Type',genre:'Genre',country:'Country',language:'Spoken language',year:'Year',excludeDocumentaries:'Exclude documentaries',length:'Length',access:'Access',style:'Style',category:'Category',list:'Saved list',mode:'Similarity mode'};
import {trackFrameActivity} from './activity.js';

function api(path,options){return trackFrameActivity(async()=>{const response=await fetch(path,{...options,redirect:'manual'});if(response.status===401||response.type==='opaqueredirect'){location.assign('/login?next=%2Fadmin');throw Error('Please sign in again.');}let data;try{data=await response.json();}catch{throw Error('Could not read the administration response.');}if(!response.ok)throw Error(data.error||'Could not load administration.');return data;});}
function table(target,headers,rows,empty){const wrap=$(target);wrap.replaceChildren();if(!rows.length){wrap.append(node('p',empty,'empty'));return;}const result=node('table'),head=node('thead'),heading=node('tr');for(const title of headers){const cell=node('th',title);cell.scope='col';heading.append(cell);}head.append(heading);const body=node('tbody');for(const row of rows){const line=node('tr');for(const [index,value] of row.entries()){const cell=node('td');cell.dataset.label=headers[index];cell.append(value instanceof Node?value:document.createTextNode(String(value)));line.append(cell);}body.append(line);}result.append(head,body);wrap.append(result);}
function importContent(summary,details=false){const fragment=document.createDocumentFragment();if(!summary){fragment.append(node('p','No subtitle-import status is available yet.'));return fragment;}fragment.append(node('span',states[summary.state]||summary.state||'Status unavailable','import-state'));const counts=node('div',null,'import-counts');for(const [label,value] of [['Titles indexed',summary.indexed],['Remaining to check',summary.remaining],['Timing reviews',summary.timingReview],['No matching track',summary.noTrack]]){const box=node('div');box.append(node('strong',number(value)),node('span',label));counts.append(box);}fragment.append(counts);if(details){const list=node('dl',null,'details-list');for(const [label,value] of [['Last reported',date(summary.updatedAt)],['Downloads remaining today',summary.quota?number(summary.quota.remaining):'Not available'],['Downloads used today',summary.quota?number(summary.quota.requests):'Not available'],['Daily quota resets',date(summary.quota?.resetTime)],['Next automatic attempt',date(summary.nextAttemptAt)],['Waiting to publish',number(summary.pending)]])list.append(node('dt',label),node('dd',value));fragment.append(list);}else fragment.append(node('p','Last reported '+date(summary.updatedAt)+(summary.nextAttemptAt?' · Next automatic attempt '+date(summary.nextAttemptAt):'')));return fragment;}
async function overview(){const data=await api('/api/admin/overview');$('metrics').replaceChildren();for(const [label,value,help] of [['Kino Lantern users',data.users,'Known to this app'],['Signed-in users',data.signedInUsers,'With an unexpired session'],['Valid sessions',data.validSessions,'May include multiple devices'],['Recently active',data.recentUsers,'Within the last five minutes']]){const card=node('article',null,'metric');card.append(node('span',label),node('strong',number(value)),node('small',help));$('metrics').append(card);}$('import-summary').replaceChildren(importContent(data.subtitleImport));$('import-details').replaceChildren(importContent(data.subtitleImport,true));}
const levelNames={general:'General',family:'Family & friends',admin:'Admin'};
async function setLevel(select,email,before){
 const level=select.value,done=message=>{$('accounts-status').textContent=message;};
 if(level==='admin'&&!confirm('Make '+email+' an administrator? They will see every user’s email, activity and searches, and can manage accounts and downloads.')){select.value=before;return;}
 select.disabled=true;
 try{await api('/api/admin/accounts/level',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,level})});await users();done(email+' is now: '+levelNames[level]+'.');}
 catch(error){select.value=before;select.disabled=false;done(error.message);}
}
function levelControl(user,data){
 if(user.email===data.owner)return 'Owner · Admin';
 if(user.level==='admin'&&!data.canManageAdmins)return levelNames.admin;
 const select=node('select');select.setAttribute('aria-label','Membership level for '+user.email);
 for(const [value,label] of Object.entries(levelNames)){if(value==='admin'&&!data.canManageAdmins)continue;const option=node('option',label);option.value=value;select.append(option);}
 select.value=user.level;select.onchange=()=>setLevel(select,user.email,user.level);return select;
}
async function decideAccount(email,decision,level){try{const result=await api('/api/admin/accounts/decision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,decision,...(level?{level}:{})})});await users();$('accounts-status').textContent=decision==='approved'?email+' can now sign in to Kino Lantern as: '+levelNames[level||'general']+'.'+(result.emailed?' They were told by email.':result.emailed===false?' The email to them could not be sent, so please tell them yourself.':''):email+' no longer has access to Kino Lantern.';}catch(error){$('accounts-status').textContent=error.message;}}
function deleteButton(email){
 const button=node('button','Delete user','danger');button.type='button';
 button.onclick=async()=>{
  if(!confirm('Permanently delete '+email+' from Kino Lantern?\n\nThis erases their favorites, watched films, recommendations, categories, friends, and search, activity and playback history. It cannot be undone.\n\nTo block someone but keep their data, use “Remove access” instead.'))return;
  button.disabled=true;
  try{await api('/api/admin/accounts/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});await users();$('accounts-status').textContent=email+' was deleted from Kino Lantern.';}
  catch(error){button.disabled=false;$('accounts-status').textContent=error.message;}
 };
 return button;
}
function accountButton(label,email,decision,secondary,level){const button=node('button',label,secondary?'secondary':'');button.type='button';button.onclick=()=>{if(decision==='declined'&&!confirm('Refuse access for '+email+'? They will be signed out and cannot use Kino Lantern until you approve them.'))return;button.disabled=true;decideAccount(email,decision,level).finally(()=>{button.disabled=false;});};return button;}
async function users(){const sequence=++userSequence,data=await api('/api/admin/users?'+new URLSearchParams({q:$('user-query').value}));if(sequence!==userSequence)return;$('requests-panel').hidden=!data.requests.length;table('requests-table',['User','Asked on','Status','Actions'],data.requests.map(row=>{const actions=node('span');actions.append(accountButton('Approve as general',row.email,'approved',false,'general'),' ',accountButton('Approve as family & friends',row.email,'approved',true,'family'));if(row.status==='pending')actions.append(' ',accountButton('Decline',row.email,'declined',true));actions.append(' ',deleteButton(row.email));return [row.email,date(row.requestedAt),row.status==='pending'?'Waiting':'Declined',actions];}),'Nobody is waiting.');table('users-table',['User','Membership','Last sign-in','Last activity','Sessions','Saved entries','Actions'],data.users.map(user=>{const identity=node('span',user.email);if(user.lastSeenAt&&Date.now()-user.lastSeenAt<300000)identity.append(node('small','Recently active','recent'));const saved=node('button',number(user.watchlistCount)+' favorites','link-button');saved.type='button';saved.title='Show Favorites, Recommendations and categories';saved.onclick=()=>showSavedLists(user.email);saved.append(node('small',number(user.categoryCount)+' categories','subtext'));const action=node('button','Sign out all devices','secondary');action.type='button';action.disabled=!user.validSessions;action.onclick=()=>{pendingEmail=user.email;$('revoke-description').textContent='End all Kino Lantern sessions for '+user.email+'?';$('revoke-dialog').showModal();};return [identity,levelControl(user,data),date(user.lastSignInAt),date(user.lastSeenAt),number(user.validSessions),saved,user.email===data.owner||user.level==='admin'&&!data.canManageAdmins?action:accountActions(user.email,action)];}),'No matching Kino Lantern users.');}
function accountActions(email,action){const actions=node('span');actions.append(action,' ',accountButton('Remove access',email,'declined',true),' ',deleteButton(email));return actions;}
async function activity(){const data=await api('/api/admin/activity?'+new URLSearchParams({email:$('activity-email').value.trim().toLowerCase()}));table('activity-table',['User','Day (UTC)','Activity','Count','Latest occurrence','Details'],data.activity.map(row=>{const open=node('button','Details','secondary');open.type='button';open.onclick=()=>showActivityDetails(row);return [row.email,row.day,kinds[row.kind]||row.kind,number(row.count),date(row.lastAt),open];}),'No recorded activity for this selection.');}
const actionVerb={PUT:'Added',POST:'Created',DELETE:'Removed',PATCH:'Changed'};
function filmLabel(movie){return movie?.title?`${movie.title}${movie.year?` (${movie.year})`:''}`:movie?.id?`Film #${movie.id}`:'';}
function activitySummary(kind,details){
 const film=filmLabel(details.movie),query=details.query||{},filters=Object.entries(query).filter(([key])=>!['offset','limit','ids','plotFirst','identify','maxResults'].includes(key));
 if(kind==='watchlist-change')return `${details.method==='DELETE'?'Removed from':'Added to'} Favorites: ${film}`;
 if(kind==='friend-change')return `${({request:'Friend request to',accept:'Accepted',decline:'Declined',withdraw:'Withdrew request to',remove:'Removed friend'})[String(details.path||'').split('/').pop()]||'Friends'}: ${details.request?.email||'unknown'}`;
 if(kind==='watched-change')return `${details.method==='DELETE'?'Unmarked as watched':'Marked as watched'}: ${film}`;
 if(kind==='recommendation-change')return `${details.method==='DELETE'?'Removed from':'Added to'} recommendations: ${film}`;
 if(kind==='recommendation-email')return `Emailed a recommendation: ${film}`;
 if(kind==='critic-search')return `Searched for reviews: ${film}`;
 if(kind==='similar-films')return `Similar films to ${film}`;
 if(kind==='category-change'){const name=details.category?.name||details.request?.name||'';const films=(details.movies||[]).map(filmLabel).join(', ');return `${actionVerb[details.method]||details.method} ${details.category?'in':''} category ${name}${films?': '+films:details.request?.filterQuery?': all results of a search':''}`.replace(/\s+/g,' ');}
 if(kind==='sign-in'||kind==='sign-out')return `${kinds[kind]} on ${details.device?.browser||'a browser'} · ${details.device?.os||'unknown device'}`;
 if(kind==='browse'||kind==='story-search'||kind==='describe-film'){const text=query.search||query.q||'';const parts=filters.filter(([key])=>!['search','q','sort'].includes(key)).map(([key,value])=>`${filterNames[key]||key}: ${value}`);
  return [text?`“${text}”`:(kind==='browse'?'Browsed':'Search'),...parts].join(' · ')+(query.offset&&query.offset!=='0'?` · more results from ${Number(query.offset)+1}`:'');}
 return details.method&&details.path?`${details.method} ${details.path}`:kinds[kind]||kind;
}
function detailValue(value){
 if(value instanceof Node)return value;
 if(value&&typeof value==='object'){const pre=node('pre',JSON.stringify(value,null,2));return pre;}
 return document.createTextNode(String(value));
}
function activityEvent(kind,event){
 const details=event.details||{},item=node('details',null,'activity-event'),summary=node('summary'),list=node('dl');
 const time=node('time',new Date(event.at).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'}));time.dateTime=new Date(event.at).toISOString();
 summary.append(time,node('strong',activitySummary(kind,details)));
 const rows=[['Exact time',`${new Date(event.at).toLocaleString(undefined,{dateStyle:'full',timeStyle:'long'})} (${new Date(event.at).toISOString().replace('T',' ').replace(/\.\d+Z$/,' UTC')})`],['Activity',kinds[kind]||kind]];
 if(details.movie)rows.push(['Film',`${filmLabel(details.movie)} · catalogue id ${details.movie.id}`]);
 if(details.movies?.length){const ul=node('ul');for(const movie of details.movies)ul.append(node('li',`${filmLabel(movie)} · catalogue id ${movie.id}`));rows.push(['Films',ul]);}
 if(details.category)rows.push(['Category',`${details.category.name||'Unnamed'} · id ${details.category.id}`]);
 const query=Object.entries(details.query||{});
 if(query.length){const ul=node('ul');for(const [key,value] of query)ul.append(node('li',`${filterNames[key]||({search:'Title search',q:'Search text',sort:'Sort',offset:'Starting at result',limit:'Results per page',list:'List',ids:'Matched film ids',plotFirst:'Plot match ids',view:'View',maxResults:'Maximum results',compare:'Compare by'}[key])||key}: ${value}`));rows.push(['Search and filters',ul]);}
 if(details.request)rows.push(['What was sent',details.request]);
 if(details.signInMethod)rows.push(['Sign-in method',details.signInMethod]);
 if(details.page)rows.push(['Page they were on',details.page]);
 if(details.device)rows.push(['Device',`${details.device.browser} · ${details.device.os}`],['Browser identification',details.device.userAgent||'Not sent']);
 if(details.method)rows.push(['Request',`${details.method} ${details.path||''}`]);
 if(details.status!=null)rows.push(['Result',`HTTP ${details.status}${details.durationMs!=null?` · ${number(details.durationMs)} ms`:''}`]);
 if(details.truncated)rows.push(['Note','Details were too long and were shortened.']);
 if(!details.method&&!details.device)rows.push(['Note','Recorded before detailed activity logging was added.']);
 for(const [label,value] of rows){const dd=node('dd');dd.append(detailValue(value));list.append(node('dt',label),dd);}
 item.append(summary,list);return item;
}
async function showActivityDetails(row){
 const dialog=$('activity-dialog'),events=$('activity-events');
 $('activity-dialog-title').textContent=`${kinds[row.kind]||row.kind} · ${row.email}`;
 $('activity-dialog-subtitle').textContent=`${row.day} (UTC) · ${number(row.count)} ${row.count===1?'action':'actions'} in total`;
 events.replaceChildren(node('p','Loading details…','empty'));if(!dialog.open)dialog.showModal();
 try{
  const data=await api('/api/admin/activity/events?'+new URLSearchParams({email:row.email,day:row.day,kind:row.kind}));
  events.replaceChildren(...data.events.map(event=>activityEvent(row.kind,event)));
  if(data.events.length===1)events.firstChild.open=true;
  const missing=row.count-data.events.length;
  if(missing>0)events.append(node('p',`${number(missing)} earlier ${missing===1?'action was':'actions were'} recorded before details were kept, or beyond the latest 500.`,'note'));
  if(!data.events.length&&!missing)events.append(node('p','No details recorded.','empty'));
 }catch(error){events.replaceChildren(node('p',error.message,'empty'));}
}
function savedFilm(movie){
 const item=node('li'),link=node('a',movie.title+(movie.year?` (${movie.year})`:''));link.href='/?movie='+movie.id;link.target='_blank';link.rel='noopener';
 item.append(link);if(movie.director)item.append(node('span',' · '+movie.director,'subtext'));
 const when=Date.parse(movie.addedAt);if(Number.isFinite(when))item.append(node('span',' · added '+date(when),'subtext'));return item;
}
function savedSection(title,movies,empty){
 const section=node('details',null,'activity-event');section.open=true;section.append(node('summary',`${title} (${number(movies.length)})`));
 if(!movies.length){section.append(node('p',empty,'empty'));return section;}
 const list=node('ol','','saved-films');movies.forEach(movie=>list.append(savedFilm(movie)));section.append(list);return section;
}
async function showSavedLists(email){
 const dialog=$('saved-dialog'),lists=$('saved-lists');
 $('saved-dialog-title').textContent='Saved films · '+email;$('saved-dialog-subtitle').textContent='';
 lists.replaceChildren(node('p','Loading…','empty'));if(!dialog.open)dialog.showModal();
 try{
  const data=await api('/api/admin/saved-lists?'+new URLSearchParams({email}));
  $('saved-dialog-subtitle').textContent=`${number(data.favorites.length)} favorites · ${number(data.recommendations.length)} recommendations · ${number((data.watched||[]).length)} watched · ${number(data.categories.length)} categories`;
  lists.replaceChildren(savedSection('Favorites',data.favorites,'No favorites.'),savedSection('My recommendations',data.recommendations,'No recommendations.'),savedSection('Watched',data.watched||[],'No watched films.'),
   ...data.categories.map(category=>savedSection('Category: '+category.name,category.movies,'This category is empty.')));
 }catch(error){lists.replaceChildren(node('p',error.message,'empty'));}
}
$('close-saved-dialog').onclick=()=>$('saved-dialog').close();
$('close-activity-dialog').onclick=()=>$('activity-dialog').close();
$('expand-activity').onclick=()=>$('activity-events').querySelectorAll('details').forEach(item=>item.open=true);
$('collapse-activity').onclick=()=>$('activity-events').querySelectorAll('details').forEach(item=>item.open=false);

async function searchHistory(){
 const params=new URLSearchParams({email:$('search-email').value.trim(),q:$('search-query').value.trim(),kind:$('search-kind').value,before:String(searchCursor)}),data=await api('/api/admin/searches?'+params);
 nextSearchCursor=data.nextCursor;$('search-older').disabled=!nextSearchCursor;$('search-newest').disabled=!searchCursor;
 table('searches-table',['When','User','Search type','Search text','Filters','Results','Outcome','Time'],data.searches.map(row=>{
  const query=node('span',row.query||'Filters only','search-query');
  const filters=node('span',Object.entries(row.filters).map(([key,value])=>(filterNames[key]||key)+': '+value).join(' · ')||'—','search-filters');
  const outcome=node('span',row.status>=400?'Failed ('+row.status+')':row.resultCount===0?'No matches':'Completed');if(row.error)outcome.append(node('small',row.error,'subtext'));
  return [date(row.createdAt),row.email,searchKinds[row.kind]||row.kind,query,filters,row.resultCount==null?'—':number(row.resultCount),outcome,number(row.durationMs)+' ms'];
 }),'No recorded searches for this selection.');
}
async function audit(){const data=await api('/api/admin/audit');table('audit-table',['When','Administrator','Action','User','Sessions ended'],data.events.map(row=>[date(row.createdAt),row.actor,({'sessions-revoked':'Signed out all devices','account-approved':'Approved account','account-declined':'Removed or declined access','account-deleted':'Deleted user','membership-general':'Set to General','membership-family':'Set to Family & friends','membership-admin':'Made administrator'})[row.action]||row.action,row.subject,number(row.affected)]),'No administrative actions have been recorded.');}
async function dvds(){const data=await api('/api/playback/dvds');table('dvds-table',['Film','Status','Languages','Review','Last checked','Action'],data.dvds.map(row=>{const retry=node('button','Check again','secondary');retry.disabled=!data.enabled;retry.onclick=async()=>{retry.disabled=true;try{await api('/api/playback/dvds/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileId:row.fileId})});retry.textContent='Check started';}catch(error){retry.disabled=false;$('error').textContent=error.message;$('error').hidden=false;}};return [row.title,({ready:'Ready',checked:'Checked; prepares on play','needs-review':'Needs review'})[row.state]||row.state,(row.languages||[]).join(', ')||'Not identified',row.reason||'—',date(row.checkedAt),retry];}),'DVDs appear here after their first check.');}
let playbackCursor=0,playbackNext=null;
async function playbackHistory(){const data=await api('/api/playback/history?'+new URLSearchParams({email:$('playback-email').value.trim(),since:$('playback-since').value,before:String(playbackCursor)}));playbackNext=data.nextCursor;$('playback-older').disabled=!playbackNext;$('playback-newest').disabled=!playbackCursor;const duration=seconds=>Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s';table('playback-table',['Started','User','Film','Status','Viewing time','Position','Last signal','Ended'],data.sessions.map(row=>[date(row.startedAt),row.email,row.title,row.active?'Playing':!row.endedAt&&Date.now()-row.lastAt>45000?'No recent signal':({ready:'Player opened',playing:'Playing',paused:'Paused',buffering:'Buffering / seeking',ended:'Reached end',stopped:'Stopped',expired:'Expired',interrupted:'Server restarted'})[row.state]||row.state,duration(row.watchedSeconds),duration(row.positionSeconds),date(row.lastAt),row.endedAt?date(row.endedAt):'—']),'No recorded playback for this selection. Earlier viewing cannot be reconstructed.');}
async function refresh(){if(busy){queued=true;return;}busy=true;$('refresh').disabled=true;$('error').hidden=true;$('status').textContent='Refreshing…';try{if(current==='users')await users();else if(current==='activity')await activity();else if(current==='searches')await searchHistory();else if(current==='audit')await audit();else if(current==='playback')await playbackHistory();else if(current==='dvds')await dvds();else await overview();$('status').textContent='Updated '+date(Date.now());}catch(error){$('error').textContent=error.message;$('error').hidden=false;$('status').textContent='Could not refresh.';}finally{busy=false;$('refresh').disabled=false;if(queued){queued=false;refresh();}}}
function view(){const key=location.hash.slice(1);current=Object.hasOwn(titles,key)?key:'overview';$('page-title').textContent=titles[current];document.title='Kino Lantern — '+titles[current];for(const name of Object.keys(titles))$('view-'+name).hidden=name!==current;for(const link of document.querySelectorAll('[data-view]')){if(link.dataset.view===current)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}refresh();}
$('refresh').onclick=refresh;$('user-search').onsubmit=event=>{event.preventDefault();refresh();};$('activity-filter').onsubmit=event=>{event.preventDefault();refresh();};$('clear-activity').onclick=()=>{$('activity-email').value='';refresh();};$('cancel-revoke').onclick=()=>{$('revoke-dialog').close();pendingEmail=null;};
$('confirm-revoke').onclick=async()=>{if(!pendingEmail)return;const button=$('confirm-revoke');button.disabled=true;try{await api('/api/admin/sessions/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:pendingEmail})});$('revoke-dialog').close();pendingEmail=null;await refresh();}catch(error){$('revoke-dialog').close();$('error').textContent=error.message;$('error').hidden=false;}finally{button.disabled=false;}};
$('search-filter').onsubmit=event=>{event.preventDefault();searchCursor=0;refresh();};
$('clear-searches').onclick=()=>{$('search-email').value='';$('search-query').value='';$('search-kind').value='';searchCursor=0;refresh();};
$('search-older').onclick=()=>{if(nextSearchCursor){searchCursor=nextSearchCursor;refresh();}};
$('search-newest').onclick=()=>{searchCursor=0;refresh();};
$('playback-filter').onsubmit=event=>{event.preventDefault();playbackCursor=0;refresh();};
$('playback-newest').onclick=()=>{playbackCursor=0;refresh();};
$('playback-older').onclick=()=>{if(playbackNext){playbackCursor=playbackNext;refresh();}};
// Suggests the emails of members and people waiting for approval in every email box while typing.
const emailHints=document.createElement('datalist');emailHints.id='member-emails';document.body.append(emailHints);
for(const id of ['user-query','activity-email','search-email','playback-email'])$(id).setAttribute('list','member-emails');
async function loadEmailHints(){
 try{const response=await fetch('/api/admin/users?q=',{redirect:'manual'});if(!response.ok)return;const data=await response.json();
  const emails=[...new Set([...(data.users||[]),...(data.requests||[])].map(row=>row.email).filter(Boolean))].sort();
  emailHints.replaceChildren(...emails.map(email=>{const option=document.createElement('option');option.value=email;return option;}));}
 catch{}
}
loadEmailHints();
window.addEventListener('hashchange',view);view();
