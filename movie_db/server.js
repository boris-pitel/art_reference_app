import {createUserRecommendations} from './core/user-recommendations.js';
import {createUserWatched} from './core/user-watched.js';
import {createFriends} from './core/friends.js';
import {createFriendEmail} from './core/friend-email.js';
import {createDirectorBios} from './core/director-bios.js';
import {setSecurityHeaders} from './core/security-headers.js';
import {createRecommendationEmail} from './core/recommendation-email.js';
import {createApprovalEmail} from './core/approval-email.js';
import {ensureCreditScope} from './core/credit-scope.js';
import { createServer, request as httpRequest } from 'node:http';
import {existsSync} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { isDocumentary } from './public/catalogue.js';
import {createBrowserCatalogue} from './core/browse.js';
import {uniqueWorks,canonicalPresentation} from './core/title-groups.js';
import {createIntelligentSearch,hasIndexedSubtitles} from './isearch/service.js';
import {createSnapshotKeeper} from './isearch/snapshot-keeper.js';
import {createPickExplainer} from './isearch/explanations.js';
import {checkPlotCandidates,plotCheckCandidates,prioritizeSupported} from './isearch/clue-reranking.js';
import {createCritiqueFinder,openCritiqueCache} from './core/critiques.js';
import {ensureFilmSeriesSchema,readFilmSeries} from './core/film-series.js';
import {readAnthologies,withAnthologyGenre} from './core/anthologies.js';
import {requestDetails,movieFromPath,summarizeBody,moviesById} from './core/activity-details.js';
import {createQueryTranslator,needsTranslation} from './isearch/translate-query.js';
import {createFilmIdentifier,filmIdentificationPayload,matchIdentifiedFilms,renderIdentificationPreview} from './isearch/identify.js';
import {readSubjects} from './enrichment/tmdb-store.js';
import {readAccessOptions} from './core/access.js';
import {readRegionalAccess,ensureRegionalSchema} from './core/regional-access.js';
import {isSameOriginWrite} from './core/request-origin.js';
import {createUserIdentity,localOwnerEmail} from './core/user-identity.js';
import {createUserWatchlist} from './core/user-watchlist.js';
import {openThemeProfiles,profileKey} from './isearch/theme-profiles.js';
import {ensureRatingsSchema,ratingsForWork} from './core/ratings.js';
import {ensureSynologySchema,readSynologyFiles,attachSynologyFile,setPublicDomain,synologyRoot} from './core/synology.js';
import {createDownloadService} from './downloads/service.js';
import {createCategories} from './core/categories.js';
import {createAccounts} from './core/accounts.js';
import {createAiUsage} from './core/ai-usage.js';
import {createPieceGuide,openPieceAnswers,MAX_QUESTION} from './core/piece-guide.js';
import {noteKey,samePiece} from './public/song-search.js';
import {createAdmin} from './core/admin.js';
import {describeSearch} from './core/search-log.js';
import {createLiteraryAuthors} from './core/literary-authors.js';
import {ensureDirectors,syncDirectors} from './core/directors.js';
import {createJellyfin} from './core/jellyfin.js';
import {createSongs} from './core/songs.js';

const root = dirname(fileURLToPath(import.meta.url));
const libraryTabs = [
  ['downloads', '/downloads', 'Downloads'],
  ['browse', '/', 'Browse'],
  ['description', '/?view=description', 'Find a film by description'],
  ['to-watch', '/?list=to-watch', 'Favorites'],
  ['recommendations', '/?list=recommendations', 'Recommendations'],
  ['watched', '/?list=watched', 'Watched'],
  ['songs', '/songs', 'Songs'],
  ['classical', '/classical', 'Classical music'],
  ['friends', '/friends', 'Friends'],
  ['help', '/help', 'Help'],
];

function renderLibraryTabs(html, url, friendRequests = 0, isAdmin = false, isOwner = false, homeLibrary = false) {
  const list = url.searchParams.get('list');
  let active = url.pathname.slice(1);
  if (!active) {
    const view = url.searchParams.get('view');
    if (view === 'description') active = 'description';
    else if (view === 'catalog-plot' || url.searchParams.get('isearch')?.trim()) active = 'browse';
    else active = ['to-watch', 'recommendations', 'watched'].includes(list) ? list : 'browse';
  }
  const links = libraryTabs.filter(([id]) => id === 'songs' ? isOwner : id === 'classical' ? homeLibrary : isAdmin || id !== 'downloads').map(([id, href, label]) =>
    `<a id="tab-${id}" href="${href}"${id === active ? ' aria-current="page"' : ''}>${label}${id === 'friends' && friendRequests ? ` · ${friendRequests} ${friendRequests === 1 ? 'request' : 'requests'}` : ''}</a>`);
  if (!isAdmin) html = html.replace(/\s*<aside id="download-review-notice"[\s\S]*?<\/aside>/, '');
  return html.replace('<!-- library tabs -->', links.join('\n'));
}

// People who have not signed in can read Help, but the library itself stays closed to them.
function renderSignInTab(html) {
  return html.replace('<!-- library tabs -->', '<a href="/login">Sign in</a>');
}

export function createApp(databasePath = resolve(root, 'data/movies.sqlite'),options={}) {
  const searchIndexPath=options.searchIndexPath??resolve(root,'data/isearch.sqlite');
  const themeProfilesPath=options.themeProfilesPath??resolve(dirname(databasePath),'theme-profiles.sqlite');
  const themeProfiles=openThemeProfiles(themeProfilesPath);
  const intelligent = options.intelligentSearch || createIntelligentSearch(searchIndexPath,{cataloguePath:databasePath,themeProfilesPath});
  const snapshotKeeper=options.snapshotKeeper?createSnapshotKeeper(searchIndexPath).start():null;
  const explainPicks = createPickExplainer(options.pickExplanations);
  const identifyFilm = createFilmIdentifier(options.filmIdentification);
  const queryTranslator = createQueryTranslator(options.queryTranslation);
  const findCritiques = options.critiqueFinder !== undefined ? options.critiqueFinder : createCritiqueFinder(options.critiques);
  const plotApiKey=(options.plotMatches?.apiKey??process.env.OPENAI_API_KEY)?.trim();
  let checkingPlots=false;
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA busy_timeout=5000');
  db.exec('CREATE INDEX IF NOT EXISTS movies_director_search ON movies(director)');
  ensureDirectors(db);
  ensureRegionalSchema(db);
  syncDirectors(db);
  const critiqueCache=openCritiqueCache(db);
  const directorBios=createDirectorBios(db,{appRoot:root,...options.directorBios});
  // Full details of one user action for Admin → User activity.
  const activityDetails=(req,url,res,started)=>{
   const details={...requestDetails(req,url),status:res.statusCode,durationMs:Math.round(performance.now()-started)};
   const movie=movieFromPath(db,url.pathname);if(movie)details.movie=movie;
   const body=summarizeBody(req.activityBody);if(body&&Object.keys(body).length)details.request=body;
   if(Array.isArray(req.activityBody?.movieIds))details.movies=moviesById(db,req.activityBody.movieIds);
   const category=/^\/api\/categories\/(\d+)/.exec(url.pathname);
   if(category){const row=db.prepare('SELECT name FROM user_categories WHERE id=?').get(Number(category[1]));details.category={id:Number(category[1]),...(row?{name:row.name}:{})};}
   return details;
  };
  ensureRatingsSchema(db);
  ensureSynologySchema(db);
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS watchlist (movie_id INTEGER PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE, added_at TEXT NOT NULL)');
  const localEmail=(options.identity?.localEmail || process.env.LOCAL_USER_EMAIL || localOwnerEmail).trim().toLowerCase();
  const legacyIdentify=createUserIdentity({...options.identity,localEmail});
  const accounts=createAccounts(db,{configPath:resolve(dirname(databasePath),'frame-auth.json'),verifyLegacy:legacyIdentify,ownerEmail:localEmail,grantsPath:resolve(dirname(databasePath),'playback-grants.sqlite'),onApprovalRequest:()=>approvalEmail.notify(),...options.accounts});
  const {membership}=accounts;
  const aiUsage=createAiUsage(db,{ownerEmail:localEmail,...options.aiUsage});
  // Dig deeper about a classical piece: a small limit of its own, because every answer searches the web.
  const digDeeper=options.pieceGuide!==undefined?options.pieceGuide:createPieceGuide(),pieceAnswers=openPieceAnswers(db),digging=new Map();
  const digUsage=createAiUsage(db,{ownerEmail:localEmail,dailyLimit:20,ownerDailyLimit:100,table:'piece_guide_usage',refusal:limit=>`You have used today’s ${limit} searches. Please try again tomorrow.`,...options.digUsage});
  const identify=req=>accounts.identify(req,legacyIdentify);
  const watchlist=createUserWatchlist(db,localEmail);
  const recommendations=createUserRecommendations(db);
  const watched=createUserWatched(db);
  const recommendationEmail=createRecommendationEmail(db,{configPath:resolve(dirname(databasePath),'frame-mail.json'),friendsOf:email=>friends.emails(email),canSee:(email,id)=>membership.homeLibrary(email)||browsing.listed(id),...options.recommendationEmail});
  const approvalEmail=createApprovalEmail(db,{ownerEmail:localEmail,enabled:recommendationEmail.enabled,deliver:recommendationEmail.deliver,origin:()=>options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin,...options.approvalEmail});
  const friends=createFriends(db,{approved:email=>accounts.approvals.approved(email),sendEmail:createFriendEmail({enabled:recommendationEmail.enabled,deliver:recommendationEmail.deliver,origin:()=>options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin}),...options.friends});
  const savedListIds=(params,userId)=>({recommendations,watched}[params.get('list')]??watchlist).ids(userId);
  const categories=createCategories(db);
  ensureFilmSeriesSchema(db);
  const admin=createAdmin(db,{dataPath:dirname(databasePath),...options.admin});
  ensureCreditScope(db);
  const browsing=createBrowserCatalogue(db,{actorCachePath:databasePath===resolve(root,'data/movies.sqlite')?resolve(root,'data/actor-search.json'):undefined});
  const authors=createLiteraryAuthors(db,{dataPath:dirname(databasePath),appRoot:root,...options.literaryAuthors});
  async function prepareAuthor(params){if(params.get('author')&&await authors.ensure(params.get('author')))browsing.invalidateQueries();}
  function categoryParams(params,user){const next=new URLSearchParams(params);if(!next.has('category')||!next.get('category'))return next;const id=Number(next.get('category'));if(!Number.isSafeInteger(id)||id<1)throw Object.assign(new Error('Invalid category'),{statusCode:400});const groups=browsing.groups(),members=new Set(categories.ids(user,id).flatMap(groups.members));if(next.has('ids'))next.set('ids',next.get('ids').split(',').map(Number).filter(id=>members.has(id)).join(','));else next.set('ids',[...members].join(','));return next;}
  const downloads=createDownloadService({dataPath:dirname(databasePath),databasePath,indexPath:searchIndexPath,appRoot:root,allowWorker:options.downloadWorker??databasePath===resolve(root,'data/movies.sqlite')});
  const jellyfin=createJellyfin({configPath:resolve(dirname(databasePath),'jellyfin.json'),...options.jellyfin});
  const songs=createSongs({configPath:resolve(dirname(databasePath),'songs-config.json'),libraryPath:resolve(dirname(databasePath),'songs.json'),textsPath:resolve(dirname(databasePath),'song-texts.json'),correctionsPath:resolve(dirname(databasePath),'song-corrections.json')});
  const classical=createSongs({configPath:resolve(dirname(databasePath),'classical-config.json'),libraryPath:resolve(dirname(databasePath),'classical.json'),notesPath:resolve(dirname(databasePath),'classical-notes.json'),poemsPath:resolve(dirname(databasePath),'classical-poems.json'),address:'/api/classical',rootOverride:null});
  const framePlayback=options.playbackEnabled??existsSync(resolve(dirname(databasePath),'playback.json'));
  const server = createServer(async (req, res) => {
    const requestStarted=performance.now();let searchEvent,searchUser;
    const send = (status, data, type = 'application/json; charset=utf-8') => {
      if(searchEvent){searchEvent.status=status;searchEvent.resultCount=status<400?(Array.isArray(data.results)?data.results.length:Array.isArray(data.guesses)?data.guesses.length:Number.isSafeInteger(data.total)?data.total:null):null;searchEvent.error=status>=400?data.error:null;}
      const body = type.startsWith('application/json') ? JSON.stringify(data) : data;
      res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(body);
    };
    try {
      setSecurityHeaders(req,res,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin);
      const url = new URL(req.url, 'http://localhost');
      if(framePlayback&&(url.pathname.startsWith('/watch/')||url.pathname.startsWith('/api/playback/'))){
        const upstream=httpRequest({hostname:'127.0.0.1',port:4319,path:req.url,method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode,response.headers);response.pipe(res);});
        upstream.on('error',()=>{if(!res.headersSent)send(503,{error:'Movie playback is starting. Please try again shortly.'});else res.destroy();});
        res.on('close',()=>upstream.destroy());req.pipe(upstream);return;
      }
      if(url.pathname.startsWith('/api/auth/'))return send(200,await accounts.handle(req,res,url.pathname));
      if(url.pathname==='/login')return send(200,await readFile(resolve(root,'public/login.html')),'text/html; charset=utf-8');
      if(url.pathname==='/account.js')return send(200,await readFile(resolve(root,'public/account.js')),'text/javascript; charset=utf-8');
      if(url.pathname==='/activity.js')return send(200,await readFile(resolve(root,'public/activity.js')),'text/javascript; charset=utf-8');
      if(url.pathname==='/activity.css')return send(200,await readFile(resolve(root,'public/activity.css')),'text/css; charset=utf-8');
      let viewer=null;
      if(accounts.mode==='frame'&&!['/style.css','/help','/help.js'].includes(url.pathname)){
        try{viewer=await identify(req);}catch(error){if(error.statusCode!==401)throw error;if(url.pathname.startsWith('/api/'))return send(401,{error:'Please sign in to Kino Lantern.'});res.writeHead(303,{'Location':'/login?next='+encodeURIComponent(url.pathname+url.search),'Cache-Control':'no-store'});return res.end();}
      }
      if(!viewer)viewer=await identify(req).catch(()=>null);
      const level=viewer?membership.level(viewer.email):'general',isAdmin=level==='admin',homeLibrary=level!=='general',isOwner=viewer?.email===localEmail;
      // Scripts that describe the home library or downloads are not sent to people who cannot use them.
      if(url.pathname==='/synology.js'&&!homeLibrary||['/downloads','/downloads.js','/admin.js'].includes(url.pathname)&&!isAdmin)return send(404,{error:'Not found'});
      // Family & friends can listen to the classical music. The songs are on trial and only their owner can see them.
      if(/^\/(?:api\/)?classical(?:[-./]|$)/.test(url.pathname)){
        if(!homeLibrary)return send(404,{error:'Not found'});
        if(url.pathname==='/api/classical/deeper'){
          // What a search cost is shown to the owner only.
          const answer=({cost,...result})=>({configured:!!digDeeper,canRefresh:isOwner,left:digUsage.left(viewer.email),result:isOwner?{...result,cost}:result});
          const known=async piece=>{for(const album of (await classical.list()).albums)for(const track of album.tracks)if(noteKey(album,track)===piece){const composer=track.composer||album.composer||'',title=track.work||track.title;return {composer,title,same:samePiece(composer,title)};}return null;};
          if(req.method==='GET'){
            const piece=url.searchParams.get('piece')??'';const work=await known(piece);if(!work)return send(404,{error:'Piece not found'});
            const saved=pieceAnswers.get(work.same);return send(200,saved?answer(saved):{configured:!!digDeeper,canRefresh:isOwner,left:digUsage.left(viewer.email),result:null});
          }
          if(req.method!=='POST')return send(405,{error:'Method not allowed'});
          if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Please ask on the Classical music page.'});
          if(!digDeeper)return send(503,{error:'Dig deeper is not set up here.'});
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,{error:'The question is too long.'});chunks.push(chunk);}
          let body;try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return send(400,{error:'The question could not be read.'});}
          const piece=typeof body?.piece==='string'?body.piece:'',question=typeof body?.question==='string'?body.question.replace(/\s+/g,' ').trim():'',work=await known(piece);
          if(!work)return send(404,{error:'Piece not found'});
          if(question.length>MAX_QUESTION)return send(400,{error:`Please keep the question under ${MAX_QUESTION} characters.`});
          if(question)return send(200,answer(await digUsage.spend(viewer.email,()=>digDeeper({composer:work.composer,title:work.title,question}))));
          const {same,...asked}=work,saved=pieceAnswers.get(same);if(saved&&!(body.refresh===true&&isOwner))return send(200,answer(saved));
          // Two people who ask about the same piece at the same time share one search.
          if(!digging.has(same))digging.set(same,digUsage.spend(viewer.email,()=>digDeeper(asked)).then(result=>pieceAnswers.set(same,result)).finally(()=>digging.delete(same)));
          return send(200,answer(await digging.get(same)));
        }
        if(!['GET','HEAD'].includes(req.method))return send(405,{error:'Method not allowed'});
        if(url.pathname==='/api/classical')return send(200,await classical.list());
        if(url.pathname==='/api/classical/notes')return send(200,await classical.notes());
        if(url.pathname==='/api/classical/poems')return send(200,await classical.poems());
        const piece=/^\/api\/classical\/([0-9a-f]{12})\/(cover|\d{1,4})$/.exec(url.pathname);
        if(piece)return await classical.send(req,res,piece[1],piece[2]);
      }
      // Both pages use the same scripts and styles.
      const shared=['/songs.js','/song-search.js','/songs.css'].includes(url.pathname);
      if(/^\/(?:api\/)?songs?(?:[-./]|$)/.test(url.pathname)){
        if(!(shared?homeLibrary:isOwner))return send(404,{error:'Not found'});
        const text=/^\/api\/songs\/([0-9a-f]{12})\/(\d{1,4})\/text$/.exec(url.pathname);
        if(text&&['PUT','DELETE'].includes(req.method)){
          if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Please make this change on the Songs page.'});
          if(req.method==='DELETE')return send(200,await songs.correct(text[1],text[2],null));
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>300000)return send(413,{error:'The text is too long.'});chunks.push(chunk);}
          let body;try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return send(400,{error:'The text could not be read.'});}
          return send(200,await songs.correct(text[1],text[2],body?.lines??[]));
        }
        if(!['GET','HEAD'].includes(req.method))return send(405,{error:'Method not allowed'});
        if(url.pathname==='/api/songs')return send(200,await songs.list());
        if(url.pathname==='/api/songs/texts')return send(200,await songs.texts());
        const song=/^\/api\/songs\/([0-9a-f]{12})\/(cover|\d{1,4})$/.exec(url.pathname);
        if(song)return await songs.send(req,res,song[1],song[2]);
      }
      const requestedMovie=/^\/api\/(?:movies|watchlist|recommendations|watched)\/(\d{1,15})(?:\/|$)/.exec(url.pathname);
      if(viewer&&!homeLibrary&&requestedMovie&&req.method!=='DELETE'&&!browsing.listed(Number(requestedMovie[1])))return send(404,{error:'Movie not found'});
      if(url.pathname==='/admin'||url.pathname.startsWith('/api/admin/')){
        const account=await identify(req),canAdmin=membership.isAdmin(account.email);
        if(url.pathname==='/api/admin/access'&&req.method==='GET')return send(200,{canAdmin,...(canAdmin?{waitingAccounts:accounts.approvals.waiting()}:{})});
        if(!canAdmin)return send(403,{error:'Only administrators can open this page.'});
        if(url.pathname==='/api/admin/downloads-authorize'&&req.method==='GET')return send(204,'','text/plain');
        if(url.pathname==='/api/admin/windows-downloads-mode'&&req.method==='GET')return send(200,{remoteWindows:!!options.downloadsManagedOnWindows});
        if(url.pathname==='/api/admin/windows-download-movie'&&req.method==='GET'){
          const id=Number(url.searchParams.get('id'));if(!Number.isSafeInteger(id)||id<1)return send(400,{error:'Invalid movie'});
          const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE name='windows_download_publications'").get();
          const row=exists&&db.prepare('SELECT movie_id FROM windows_download_publications WHERE windows_movie_id=?').get(id);
          if(!row)return send(409,{error:'This completed download is still being published to the Mac. Please try again shortly.'});
          res.writeHead(303,{Location:'/?movie='+row.movie_id,'Cache-Control':'no-store'});return res.end();
        }
        if(url.pathname==='/admin'&&req.method==='GET')return send(200,await readFile(resolve(root,'public/admin.html')),'text/html; charset=utf-8');
        if(req.method==='GET'){
          if(url.pathname==='/api/admin/overview')return send(200,await admin.overview());
          if(url.pathname==='/api/admin/users')return send(200,{users:admin.users(url.searchParams.get('q')||'').map(user=>({...user,level:membership.level(user.email)})),requests:accounts.approvals.list(),owner:localEmail,canManageAdmins:account.email===localEmail});
          if(url.pathname==='/api/admin/activity')return send(200,{activity:admin.activity(url.searchParams.get('email')||'')});
          if(url.pathname==='/api/admin/saved-lists')return send(200,admin.savedLists(url.searchParams.get('email')||''));
          if(url.pathname==='/api/admin/activity/events')return send(200,{events:admin.activityEvents(url.searchParams.get('email')||'',url.searchParams.get('day')||'',url.searchParams.get('kind')||'')});
          if(url.pathname==='/api/admin/searches')return send(200,admin.searches(url.searchParams));
          if(url.pathname==='/api/admin/audit')return send(200,{events:admin.audit()});
          return send(404,{error:'Administration page not found'});
        }
        if(!['/api/admin/sessions/revoke','/api/admin/accounts/decision','/api/admin/accounts/level','/api/admin/accounts/delete'].includes(url.pathname)||req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>2048)return send(413,{error:'Request is too large'});chunks.push(chunk);}
        let body;try{body=JSON.parse(Buffer.concat(chunks));}catch{return send(400,{error:'Invalid JSON'});}
        if(url.pathname==='/api/admin/accounts/level')return send(200,membership.set(account.email,body?.email,body?.level));
        if(url.pathname==='/api/admin/accounts/delete')return send(200,accounts.remove(account.email,body?.email));
        membership.guard(account.email,body?.email);
        if(url.pathname==='/api/admin/accounts/decision'){
          const {email,decision,level}=body??{};
          // Removing somebody also removes their level, so a later approval starts again as a general member.
          if(decision==='declined'&&typeof email==='string'&&membership.level(email.trim().toLowerCase())!=='general')membership.set(account.email,email,'general');
          const before=typeof email==='string'?accounts.approvals.status(email.trim().toLowerCase()):undefined;
          const decided=accounts.approvals.decide(account.email,email,decision);
          if(decision==='approved'&&level)membership.set(account.email,email,level);
          const welcomed=decided.status==='approved'&&before!=='approved'?{emailed:await approvalEmail.approved(decided.email)}:{};
          return send(200,{...decided,level:membership.level(decided.email),...welcomed});
        }
        return send(200,admin.revokeSessions(account.email,body?.email));
      }
      const personal = url.pathname === '/api/director-bio' || url.pathname === '/api/friends' || url.pathname.startsWith('/api/friends/') || url.pathname === '/api/watched' || url.pathname.startsWith('/api/watched/') || url.pathname === '/api/recommendations' || url.pathname.startsWith('/api/recommendations/') || url.pathname === '/api/watchlist' || url.pathname.startsWith('/api/watchlist/') || url.pathname === '/api/categories' || url.pathname.startsWith('/api/categories/') || url.pathname === '/api/browse' || url.pathname === '/api/isearch' || url.pathname === '/api/isearch/identify-preview' || /^\/api\/movies\/\d+\/(similar|theme-profile|critiques)$/.test(url.pathname);
      const user = personal ? await identify(req) : null;
      const describing=url.pathname==='/api/isearch'&&req.method==='POST'&&url.searchParams.get('identify')==='1';
      if(user&&(req.method==='GET'||describing)&&url.pathname!=='/api/isearch/identify-preview'){
        searchEvent=describeSearch(url.pathname,url.searchParams,req.method);searchUser=user;
        if(searchEvent)res.once('finish',()=>{try{admin.recordSearch(searchUser.email,{...searchEvent,durationMs:performance.now()-requestStarted});}catch(error){console.error('Could not record search history:',error.message);}});
        if(!describing)await prepareAuthor(url.searchParams);
      }
      if(user){
        const activity=url.pathname==='/api/browse'?'browse':req.method==='POST'&&url.pathname.startsWith('/api/friends/')?'friend-change':describing?'describe-film':url.pathname==='/api/isearch'?'story-search':/^\/api\/movies\/\d+\/similar$/.test(url.pathname)?'similar-films':req.method!=='GET'&&url.pathname.startsWith('/api/watchlist/')?'watchlist-change':req.method!=='GET'&&url.pathname.startsWith('/api/watched/')?'watched-change':req.method==='POST'&&/^\/api\/recommendations\/\d+\/email$/.test(url.pathname)?'recommendation-email':req.method!=='GET'&&url.pathname.startsWith('/api/recommendations/')?'recommendation-change':req.method!=='GET'&&url.pathname.startsWith('/api/categories')?'category-change':req.method==='POST'&&/^\/api\/movies\/\d+\/critiques$/.test(url.pathname)?'critic-search':null;
        if(activity&&(describing||!(url.pathname==='/api/isearch'&&req.method==='POST')))res.once('finish',()=>{if(res.statusCode>=200&&res.statusCode<300)try{admin.record(user.email,activity,activityDetails(req,url,res,requestStarted));}catch(error){console.error('Could not record account activity:',error.message);}});
      }
      if(url.pathname==='/api/categories'||url.pathname.startsWith('/api/categories/')){
        const groups=browsing.groups();
        if(url.pathname==='/api/categories'&&req.method==='GET'){const movie=Number(url.searchParams.get('movieId'));return send(200,{categories:categories.list(user.id,groups).map(c=>({...c,...(movie?{contains:categories.ids(user.id,c.id).some(id=>groups.workId(id)===groups.workId(movie))}:{})}))});}
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const match=/^\/api\/categories\/(\d+)(\/items)?$/.exec(url.pathname);
        if(match&&!match[2]&&req.method==='DELETE'){categories.delete(user.id,Number(match[1]));return send(200,{deleted:true});}
        if(!(url.pathname==='/api/categories'&&req.method==='POST')&&!(match?.[2]&&['PUT','DELETE'].includes(req.method)))return send(405,{error:'Method not allowed'});
        const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>250000)return send(413,{error:'Category request is too large'});chunks.push(chunk);}let body;try{body=JSON.parse(Buffer.concat(chunks).toString());if(!body||typeof body!=='object'||Array.isArray(body))throw Error();}catch{return send(400,{error:'Invalid JSON'});}req.activityBody=body;
        if(url.pathname==='/api/categories')return send(201,{category:categories.create(user.id,body.name)});
        const id=Number(match[1]);categories.owned(user.id,id);let movies;
        if(req.method==='PUT'&&typeof body.filterQuery==='string'){if(body.filterQuery.length>200000)return send(400,{error:'Search is too large'});const filters=new URLSearchParams(body.filterQuery);await prepareAuthor(filters);movies=browsing.eligible(categoryParams(filters,user.id),savedListIds(filters,user.id),{homeLibrary}).map(m=>m.id);}
        else{if(!Array.isArray(body.movieIds)||body.movieIds.length>20000||body.movieIds.some(id=>!Number.isSafeInteger(id)||id<1))return send(400,{error:'Select valid movie IDs'});movies=body.movieIds;const count=db.prepare('SELECT count(*) n FROM movies WHERE id IN (SELECT value FROM json_each(?))').get(JSON.stringify([...new Set(movies)])).n;if(count!==new Set(movies).size||req.method==='PUT'&&!homeLibrary&&movies.some(id=>!browsing.listed(id)))return send(404,{error:'Movie not found'});}
        return send(200,req.method==='PUT'?categories.add(user.id,id,movies,groups):categories.remove(user.id,id,movies,groups));
      }
      if(url.pathname==='/api/downloads'||url.pathname.startsWith('/api/downloads/')){
        const account=await identify(req);if(!membership.isAdmin(account.email))return send(403,{error:'Only administrators can open this page.'});
        if(req.method==='POST')res.once('finish',()=>{if(res.statusCode>=200&&res.statusCode<300)try{admin.record(account.email,'download-management',activityDetails(req,url,res,requestStarted));}catch(error){console.error('Could not record download activity:',error.message);}});
        const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host||'')&&!Object.keys(req.headers).some(k=>k.startsWith('cf-')||k.startsWith('x-forwarded-')||k==='forwarded');
        if(req.method==='GET'&&url.pathname==='/api/downloads')return send(200,{...downloads.status(),local});
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        if(url.pathname==='/api/downloads/config'&&!local)return send(403,{error:'Enter BitTorrent credentials only in Kino Lantern on this computer at http://127.0.0.1:4318/downloads.'});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,{error:'Request is too large'});chunks.push(chunk);}
        let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(400,{error:'Invalid JSON'});}req.activityBody=body;
        if(url.pathname==='/api/downloads/config')return send(200,await downloads.configure(body));
        if(url.pathname==='/api/downloads/pause')return send(200,downloads.pause());
        if(url.pathname==='/api/downloads/resume')return send(200,downloads.resume());
        if(url.pathname==='/api/downloads/search')return send(200,await downloads.search(body.query,body.year));
        if(url.pathname==='/api/downloads/details')return send(200,await downloads.preview(body.tmdbId));
        const job=/^\/api\/downloads\/([A-Fa-f0-9]{40})\/(review|retry)$/.exec(url.pathname);
        if(job)return send(200,job[2]==='review'?downloads.review(job[1].toUpperCase(),body):downloads.retry(job[1].toUpperCase()));
        return send(404,{error:'Not found'});
      }
      if(/^\/api\/movies\/\d+\/jellyfin$/.test(url.pathname)){
        await identify(req);
        if(!homeLibrary)return send(404,{error:'Not found'});
        if(req.method!=='GET')return send(405,{error:'Method not allowed'});
        const id=Number(url.pathname.split('/')[3]);
        if(!Number.isSafeInteger(id)||!db.prepare('SELECT 1 FROM movies WHERE id=?').get(id))return send(404,{error:'Movie not found'});
        const files=readSynologyFiles(db,browsing.groups().members(id),options.synology?.root);
        if(framePlayback)return send(200,{enabled:true,available:true,frame:true,links:files.map(file=>({fileId:file.id,url:`/watch/${file.id}`}))});
        return send(200,await jellyfin.links(files));
      }
      if(url.pathname==='/api/synology'||/^\/api\/movies\/\d+\/synology(?:\/\d+)?$/.test(url.pathname)){
        const account=await identify(req),canEdit=membership.isAdmin(account.email);
        if(!homeLibrary)return send(404,{error:'Not found'});
        if(url.pathname==='/api/synology')return req.method==='GET'?send(200,{canEdit,root:synologyRoot}):send(405,{error:'Method not allowed'});
        if(!['POST','PUT','DELETE'].includes(req.method))return send(405,{error:'Method not allowed'});
        if(!canEdit)return send(403,{error:'Only administrators can manage Synology files.'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const id=Number(url.pathname.split('/')[3]),groups=browsing.groups();
        if(!db.prepare('SELECT 1 FROM movies WHERE id=?').get(id))return send(404,{error:'Movie not found'});
        if(req.method==='DELETE'){
          const fileId=Number(url.pathname.split('/')[5]);
          const result=db.prepare('DELETE FROM synology_files WHERE id=? AND movie_id IN (SELECT value FROM json_each(?))').run(fileId,JSON.stringify(groups.members(id)));
          if(!result.changes)return send(404,{error:'File registration not found'});
        }else{
          if((url.pathname.split('/').length===6)!==(req.method==='PUT'))return send(405,{error:'Method not allowed'});
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,{error:'Filename is too long'});chunks.push(chunk);}
          let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(400,{error:'Invalid JSON'});}
          if(req.method==='PUT'){if(!setPublicDomain(db,Number(url.pathname.split('/')[5]),groups.members(id),value?.publicDomain))return send(404,{error:'File registration not found'});}
          else await attachSynologyFile(db,groups.workId(id),value.relativePath,options.synology);
        }
        browsing.invalidate();
        return send(200,{files:readSynologyFiles(db,groups.members(id),options.synology?.root)});
      }
      if(url.pathname==='/api/friends'){
        if(req.method!=='GET')return send(405,{error:'Method not allowed'});
        return send(200,friends.overview(user.email));
      }
      if(url.pathname.startsWith('/api/friends/')){
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>2048)return send(413,{error:'Request is too large'});chunks.push(chunk);}
        let body;try{body=JSON.parse(Buffer.concat(chunks));}catch{return send(400,{error:'Invalid JSON'});}req.activityBody=body;
        const result=friends.act(user.email,url.pathname.slice('/api/friends/'.length),body?.email);
        return send(200,{...result,...friends.overview(user.email)});
      }
      if(url.pathname==='/api/recommendations/email-recipients'&&req.method==='GET'){
        const enabled=recommendationEmail.enabled();
        return send(200,{enabled,recipients:enabled?recommendationEmail.recipients(user.email):[]});
      }
      const emailMatch=/^\/api\/recommendations\/(\d+)\/email$/.exec(url.pathname);
      if(emailMatch){
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,{error:'Request is too large'});chunks.push(chunk);}
        let body;try{body=JSON.parse(Buffer.concat(chunks));}catch{return send(400,{error:'Invalid JSON'});}req.activityBody=body;
        const requested=Number(emailMatch[1]);
        if(!Number.isSafeInteger(requested)||!db.prepare('SELECT 1 FROM movies WHERE id=?').get(requested))return send(404,{error:'Movie not found'});
        const movie=db.prepare('SELECT id,title,year,director,country,runtime_minutes,poster_url,description FROM movies WHERE id=?').get(browsing.groups().workId(requested));
        if(!movie)return send(404,{error:'Movie not found'});
        const origin=options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin??`http://${req.headers.host}`;
        return send(200,await recommendationEmail.send({sender:user.email,recipient:body?.to,note:body?.note??'',movie,origin}));
      }
      const personalList=url.pathname.startsWith('/api/recommendations')?recommendations:url.pathname.startsWith('/api/watched')?watched:watchlist;
      if (['/api/watchlist','/api/recommendations','/api/watched'].includes(url.pathname) && req.method === 'GET') {
        const {workId}=browsing.groups();
        const items=uniqueWorks(personalList.items(user.id),workId,item=>item.movie_id)
          .map(item=>({...item,movie_id:workId(item.movie_id)}));
        return send(200,{user:{email:user.email},items});
      }
      if (/^\/api\/(?:watchlist|recommendations|watched)\/\d+$/.test(url.pathname) && ['PUT','DELETE'].includes(req.method)) {
        if (!isSameOriginWrite(req.headers, options.publicOrigin ?? process.env.PUBLIC_ORIGIN ?? accounts.publicOrigin)) return send(403,{error:'Only same-origin JSON requests are allowed'});
        const id = Number(url.pathname.split('/').pop());
        if (!Number.isSafeInteger(id) || !db.prepare('SELECT id FROM movies WHERE id=?').get(id)) return send(404,{error:'Movie not found'});
        const {workId,members}=browsing.groups();
        if (req.method === 'PUT') {
          if (!personalList.items(user.id).some(item=>workId(item.movie_id)===workId(id))) personalList.save(user.id,workId(id));
        } else personalList.removeMany(user.id,members(id));
        return send(200,{saved:req.method==='PUT',movieId:id});
      }
      if(/^\/api\/movies\/\d+\/theme-profile$/.test(url.pathname)){
        const id=Number(url.pathname.split('/')[3]),canonical=browsing.groups().workId(id);
        if(!db.prepare('SELECT 1 FROM movies WHERE id=?').get(canonical))return send(404,{error:'Movie not found'});
        const key=profileKey(db,canonical),canEdit=membership.isAdmin(user.email);
        if(req.method==='GET')return send(200,{record:themeProfiles.get(key),canEdit,localOnly:true});
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!canEdit)return send(403,{error:'Only administrators can review shared theme profiles.'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>32768)return send(413,{error:'Profile review is too large'});chunks.push(chunk);}
        let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(400,{error:'Invalid JSON'});}
        return send(200,{record:themeProfiles.review(key,value,user.email),canEdit,localOnly:true});
      }
      if(/^\/api\/movies\/\d+\/critiques$/.test(url.pathname)){
        const id=Number(url.pathname.split('/')[3]),workId=browsing.groups().workId(id);
        const movie=db.prepare('SELECT id,title,year,director,country,content_type FROM movies WHERE id=?').get(workId);
        if(!movie)return send(404,{error:'Movie not found'});
        if(req.method==='GET')return send(200,{configured:!!findCritiques,result:critiqueCache.get(workId)});
        if(req.method!=='POST')return send(405,{error:'Method not allowed'});
        if(!findCritiques)return send(503,{error:'Critic search is not configured.'});
        if(!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin))return send(403,{error:'Only same-origin JSON requests are allowed'});
        return send(200,{configured:true,result:critiqueCache.set(workId,await aiUsage.spend(user.email,()=>findCritiques(movie)))});
      }
      if(url.pathname==='/api/isearch/identify-preview'){
        if(req.method!=='GET')return send(405,{error:'Method not allowed'});
        if(!identifyFilm)return send(503,{error:'Film identification is not configured.'});
        const query=(url.searchParams.get('q')||'').trim();
        if(!query||query.length>600)return send(400,{error:'Describe what you want to find in 1–600 characters.'});
        return send(200,renderIdentificationPreview(filmIdentificationPayload(query,url.searchParams)),'text/html; charset=utf-8');
      }
      if (req.method !== 'GET' && !(url.pathname === '/api/isearch' && req.method === 'POST')) return send(405, { error: 'Method not allowed' });
      if(url.pathname==='/api/browse/meta')return send(200,{...browsing.meta({homeLibrary}),...(identifyFilm?{canIdentify:true}:{})});
      if(url.pathname==='/api/browse')return send(200,browsing.browse(categoryParams(url.searchParams,user.id),savedListIds(url.searchParams,user.id),{preserveIdsOrder:url.searchParams.has('ids'),homeLibrary}));
      if(url.pathname==='/api/director-bio'){const name=url.searchParams.get('name')||'',movie=url.searchParams.get('movie');if(!name.trim()||name.length>200||(movie!==null&&!/^[1-9]\d{0,14}$/.test(movie)))return send(400,{error:'Invalid director'});return send(200,await directorBios.get(name,movie&&Number(movie),homeLibrary?{}:{listed:browsing.listed}));}
      if(url.pathname==='/api/people'){const kind=url.searchParams.get('kind'),q=url.searchParams.get('q')||'';if(!['actor','director','author'].includes(kind)||q.length>200)return send(400,{error:'Invalid people search'});if(kind==='author'){if(await authors.ensure(q))browsing.invalidateQueries();return send(200,{names:authors.suggestions(q)});}return send(200,{names:browsing.people(kind,q,{homeLibrary})});}
      if (url.pathname === '/api/isearch') {
        const explaining = req.method === 'POST';
        const identifying=explaining&&url.searchParams.get('identify')==='1';
        const checking=explaining&&!identifying&&url.searchParams.get('plotMatches')==='1';
        if (explaining) {
          if (!isSameOriginWrite(req.headers,options.publicOrigin??process.env.PUBLIC_ORIGIN??accounts.publicOrigin)) return send(403,{error:'Only same-origin JSON requests are allowed'});
          if (checking&&!plotApiKey) return send(503,{error:'Plot checks are not configured.'});
          if (identifying&&!identifyFilm) return send(503,{error:'Film identification is not configured.'});
          if (!identifying&&!checking&&!explainPicks) return send(503,{error:'Movie explanations are not configured.'});
          if(identifying&&url.searchParams.has('preview'))return send(400,{error:'Use the separate identification preview endpoint.'});
          await prepareAuthor(url.searchParams);
        }
        const query=(url.searchParams.get('q')||'').trim();if(!query||query.length>600)return send(400,{error:'Describe what you want to find in 1–600 characters.'});
        const saved=savedListIds(url.searchParams,user.id);
        const eligible=browsing.eligible(categoryParams(url.searchParams,user.id),saved,{homeLibrary});
        if(checking){
          if(checkingPlots)return send(429,{error:'Another plot check is running. Try again shortly.'});
          checkingPlots=true;
        }
        try {
          const {workId,members}=browsing.groups();
          if(identifying){
            const {guesses,outOfScope}=await aiUsage.spend(user.email,()=>identifyFilm(query,url.searchParams));
            if(outOfScope)return send(200,{guesses:[],outOfScope:true});
            const labels={actor:'Actor',director:'Director',year:'Year',country:'Production country',language:'Spoken language',genre:'Genre',
              type:'Type',provider:'Provider',access:'Access',list:'List',category:'Category',style:'Style',search:'Title search',author:'Literary source',excludeDocumentaries:'Exclude documentaries',length:'Length'};
            const excludedFilters=id=>Object.entries(labels).filter(([key])=>{
              const value=url.searchParams.get(key);
              if(!value)return false;
              const filter=new URLSearchParams({ids:members(id).join(','),[key]:value});
              for(const related of ({style:['styleDirectors'],search:['exactTitle']}[key]??[])){
                if(url.searchParams.has(related))filter.set(related,url.searchParams.get(related));
              }
              return !browsing.eligible(categoryParams(filter,user.id),saved,{homeLibrary}).length;
            }).map(([,label])=>label);
            return send(200,{guesses:matchIdentifiedFilms(guesses,browsing.eligible(new URLSearchParams(),undefined,{homeLibrary}),workId,
              new Set(eligible.map(movie=>movie.id)),excludedFilters)});
          }
          // A description in another language is searched in English; without a translation the original is searched.
          let searchQuery=query,translatedQuery=null,translationFailed=false;
          if(queryTranslator&&needsTranslation(query)){
            try{translatedQuery=queryTranslator.cached(query)??await aiUsage.spend(user.email,()=>queryTranslator.translate(query));searchQuery=translatedQuery;}
            catch(error){translationFailed=true;console.error('Query translation failed:',error.message);}
          }
          const result=await intelligent.search(searchQuery,eligible,{plotClues:checking});
          const results=uniqueWorks(result.results,workId);
          const storySearch=!result.interpretation?.dialogue&&!result.interpretation?.person;
          if (checking) {
            if (!storySearch) return send(422,{error:'Plot checks are available for story searches.'});
            const {candidates,additional}=plotCheckCandidates(db,results,result.plotClues??[],workId);
            try{
              const {support,unchecked}=await aiUsage.spend(user.email,()=>checkPlotCandidates(query,candidates,{apiKey:plotApiKey,request:options.plotMatches?.request}));
              const checked=candidates.length-unchecked;
              if(!checked&&unchecked)return send(502,{error:'Could not check any plot matches. Your original results are still available.',unchecked});
              const ids=prioritizeSupported(candidates,support).filter(row=>support.has(row.id)).map(row=>row.id);
              return send(200,{ids,checked,additional:additional.filter(row=>support.has(row.id)),...(unchecked?{unchecked}:{})});
            }catch(error){
              if(error.statusCode===429)throw error;
              return send(502,{error:'Could not check plot matches. Your original results are still available.'});
            }
          }
          if (explaining) {
            if (!storySearch) return send(422,{error:'Explanations are available for story searches.'});
            const lookup=db.prepare('SELECT id,title,year,director,country,genres_json,description FROM movies WHERE id=?');
            const movies=results.slice(0,5).map(({id})=>lookup.get(id)).filter(Boolean)
              .map(movie=>({...movie,description:movie.description?.slice(0,1000)??''}));
            return send(200,{picks:movies.length?await aiUsage.spend(user.email,()=>explainPicks(query,movies)):[]});
          }
          return send(200,{...result,results,query,...(translatedQuery?{translatedQuery}:{}),...(translationFailed?{translationFailed:true}:{}),eligible:new Set(eligible.map(movie=>workId(movie.id))).size,
            ...(explainPicks&&storySearch&&results.length?{canExplain:true}:{}),
            ...(plotApiKey&&storySearch&&eligible.length?{canCheckPlots:true}:{})});
        }
        catch(error){return send(error.statusCode??503,{error:error.message});}
        finally{if(checking)checkingPlots=false;}
      }
      if(/^\/api\/movies\/\d+\/similar$/.test(url.pathname)){
        const id=Number(url.pathname.split('/')[3]),groups=browsing.groups();
        const movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(id));
        if(!movie)return send(404,{error:'Movie not found'});
        if(searchEvent)searchEvent.query=movie.title;
        const mode=url.searchParams.get('mode')||'story';
        if(!['story','themes'].includes(mode))return send(400,{error:'Unknown similarity mode'});
        const seed={...movie,workId:groups.workId(id),memberIds:groups.members(id),similarityMode:mode,themeKey:profileKey(db,movie.id)};
        const eligible=browsing.eligible(categoryParams(url.searchParams,user.id),savedListIds(url.searchParams,user.id),{homeLibrary}).filter(candidate=>
          groups.workId(candidate.id)!==seed.workId&&(candidate.content_type??'film')===(seed.content_type??'film')&&
          isDocumentary(candidate)===isDocumentary(seed));
        try{
          const result=await intelligent.similar(seed,eligible);
          const cards=browsing.browse(new URLSearchParams({ids:result.results.map(r=>r.id).join(','),limit:'24'}),undefined,{homeLibrary}).movies;
          const byId=new Map(cards.map(card=>[card.id,card]));
          const plotFor=db.prepare('SELECT description FROM movies WHERE id=?');
          return send(200,{...result,seed:{id:movie.id,title:movie.title,year:movie.year},
            results:result.results.filter(r=>byId.has(r.id)).map(r=>({...byId.get(r.id),...r,plot:plotFor.get(r.id)?.description?.trim()||''})),eligible:eligible.length});
        }catch(error){return send(['NO_PLOT','NO_PROFILE'].includes(error.code)?422:503,{error:error.message});}
      }
      if(url.pathname==='/downloads')return send(200,await readFile(resolve(root,'public/downloads.html')),'text/html; charset=utf-8');
      if(url.pathname==='/downloads.js')return send(200,await readFile(resolve(root,'public/downloads.js')),'text/javascript; charset=utf-8');
      if(url.pathname==='/admin.js')return send(200,await readFile(resolve(root,'public/admin.js')),'text/javascript; charset=utf-8');
      if(url.pathname==='/admin.css')return send(200,await readFile(resolve(root,'public/admin.css')),'text/css; charset=utf-8');
      if(url.pathname==='/synology.js')return send(200,await readFile(resolve(root,'public/synology.js')),'text/javascript; charset=utf-8');
      if(url.pathname==='/library-state.js')return send(200,await readFile(resolve(root,'public/library-state.js')),'text/javascript; charset=utf-8');
      if (/^\/api\/movies\/\d+$/.test(url.pathname)) {
        const id = Number(url.pathname.split('/').pop());
        const movie = db.prepare('SELECT * FROM movies WHERE id=?').get(id);
        if (!movie) return send(404, { error: 'Movie not found' });
        const groups=browsing.groups(),members=groups.members(id);
        movie.workId=groups.workId(id);
        if(homeLibrary)Object.assign(movie,{synologyFiles:readSynologyFiles(db,members,options.synology?.root),homeLibraryModule:'/synology.js'});
        // Everybody else is offered only the films marked as public domain, without any detail of where they are kept.
        else if(framePlayback)movie.publicFilms=readSynologyFiles(db,members,options.synology?.root).filter(file=>file.publicDomain).map(file=>({url:'/watch/'+file.id}));
        movie.ratings=ratingsForWork(db,members);
        if(movie.workId!==id)Object.assign(movie,canonicalPresentation(movie,
          db.prepare('SELECT id,title,year,poster_url FROM movies WHERE id=?').get(movie.workId)));
        const subtitleStatus=hasIndexedSubtitles(searchIndexPath,id);
        movie.iSearchSubtitles=subtitleStatus===false&&members.some(member=>member!==id&&hasIndexedSubtitles(searchIndexPath,member)===true)
          ? true : subtitleStatus;
        movie.relatedTitles=db.prepare("SELECT m.id,m.title FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE p.provider_id='mhz_choice' AND p.provider_movie_id='1100369' AND EXISTS(SELECT 1 FROM provider_movies root WHERE root.movie_id=? AND root.provider_id='prime_video' AND root.provider_movie_id='tv:3034')").all(id);
        const anthology=readAnthologies(db,members);movie.anthology=[...new Set(members.flatMap(member=>anthology.get(member)||[]))];if(movie.anthology.length)withAnthologyGenre(movie);
        if(homeLibrary)movie.filmSeries=readFilmSeries(db,members).map(({series,label,volume,title})=>({series,label,volume,title}));
        movie.subjects=readSubjects(db,id).get(id)||[];
        movie.literarySources=authors.sources(members);
        movie.access_options=members.flatMap(member=>readAccessOptions(db,member).get(member)||[]);
        movie.regionalAccess=readRegionalAccess(db,members);
        movie.extendedPlots = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movie_plots'").get() ? db.prepare('SELECT source,imdb_id,plot,source_url,checked_at FROM movie_plots WHERE movie_id=?').all(id) : [];
        movie.listings = db.prepare('SELECT pm.*,p.name FROM provider_movies pm JOIN providers p ON p.id=pm.provider_id WHERE pm.movie_id IN (SELECT value FROM json_each(?)) ORDER BY pm.movie_id<>?,pm.id')
          .all(JSON.stringify(members),id);
        for (const listing of movie.listings){listing.offers = db.prepare('SELECT country_code,access_type,url FROM availability WHERE provider_movie_id=?').all(listing.id);listing.accessOptions=movie.access_options.filter(o=>o.listingId===listing.id);}
        return send(200, movie);
      }
      const files = { '/songs':['songs.html','text/html'], '/classical':['classical.html','text/html'], '/songs.js':['songs.js','text/javascript'], '/song-search.js':['song-search.js','text/javascript'], '/songs.css':['songs.css','text/css'], '/friends':['friends.html','text/html'], '/friends.js':['friends.js','text/javascript'], '/help':['help.html','text/html'], '/help.js':['help.js','text/javascript'], '/director-card.js':['director-card.js','text/javascript'], '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/people-hints.js':['people-hints.js','text/javascript'], '/recent-searches.js':['recent-searches.js','text/javascript'], '/recommend-email.js':['recommend-email.js','text/javascript'], '/critic-links.js':['critic-links.js','text/javascript'], '/critiques.js':['critiques.js','text/javascript'], '/view-history.js':['view-history.js','text/javascript'], '/detail-history.js':['detail-history.js','text/javascript'], '/catalogue.js': ['catalogue.js', 'text/javascript'], '/styles.js': ['styles.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
      if (!files[url.pathname]) return send(404, { error: 'Not found' });
      const [file, type] = files[url.pathname];
      if(type==='text/html'){
        const page=await readFile(resolve(root,'public',file),'utf8');
        return send(200,viewer?renderLibraryTabs(page,url,friends.waiting(viewer.email),isAdmin,isOwner,homeLibrary):renderSignInTab(page),'text/html; charset=utf-8');
      }
      return send(200, await readFile(resolve(root, 'public', file)), `${type}; charset=utf-8`);
    } catch (error) { if(error.statusCode)return send(error.statusCode,{error:error.message});console.error(error); send(500, { error: 'Unable to load catalogue' }); }
  });
  server.on('close', () => { approvalEmail.close();snapshotKeeper?.close();intelligent.close?.();themeProfiles.close();downloads.close(); db.close(); });
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const port = Number(process.env.PORT || 4318);
    const server = createApp(undefined,{snapshotKeeper:true});
    server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => console.log(`Movie Library: http://127.0.0.1:${port}`));
  } catch (error) { console.error(`Cannot open movie database. Run collection and import first. ${error.message}`); process.exitCode = 1; }
}
