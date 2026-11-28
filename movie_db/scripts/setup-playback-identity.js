// Owner-authorized local setup. Credentials never go to a browser or log.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
const path=new URL('../data/playback.json',import.meta.url);
if(existsSync(path))throw Error('Playback identity is already configured; refusing to replace credentials.');
const admin=JSON.parse(readFileSync(new URL('../data/jellyfin.json',import.meta.url)));
const authorization=token=>`MediaBrowser Client="Frame", Device="Frame playback", DeviceId="frame-playback", Version="1.0"${token?`, Token="${token}"`:''}`;
async function request(route,{token=admin.apiKey,body}={}){
 const r=await fetch(new URL(route,admin.baseUrl),{method:body?'POST':'GET',headers:{Authorization:authorization(token),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error(`Jellyfin setup failed (${r.status}) at ${route}`);
 return r.status===204?null:r.json();
}
const users=await request('Users');
if(users.some(u=>u.Name==='Frame playback'))throw Error('An existing Frame playback identity requires owner review.');
const libraries=await request('Library/VirtualFolders');
const folders=libraries.filter(x=>x.CollectionType==='movies').map(x=>x.ItemId);
if(!folders.length)throw Error('No movie library found.');
const password=randomBytes(40).toString('base64url');
const user=await request('Users/New',{body:{Name:'Frame playback',Password:password}});
const policy={...user.Policy,IsAdministrator:false,IsHidden:true,IsDisabled:false,
 EnableCollectionManagement:false,EnableSubtitleManagement:false,EnableLyricManagement:false,
 EnableUserPreferenceAccess:false,EnableRemoteControlOfOtherUsers:false,EnableSharedDeviceControl:false,
 EnableRemoteAccess:false,EnableLiveTvManagement:false,EnableLiveTvAccess:false,EnableMediaPlayback:true,
 EnableAudioPlaybackTranscoding:true,EnableVideoPlaybackTranscoding:true,EnablePlaybackRemuxing:true,
 EnableContentDeletion:false,EnableContentDeletionFromFolders:[],EnableContentDownloading:false,
 EnableSyncTranscoding:false,EnableMediaConversion:false,EnableAllDevices:true,
 EnableAllChannels:false,EnabledChannels:[],EnableAllFolders:false,EnabledFolders:folders,
 EnablePublicSharing:false,MaxActiveSessions:4,RemoteClientBitrateLimit:8000000,SyncPlayAccess:'None'};
await request(`Users/${user.Id}/Policy`,{body:policy});
const session=await request('Users/AuthenticateByName',{token:null,body:{Username:'Frame playback',Pw:password}});
if(!session.AccessToken||session.User?.Policy?.IsAdministrator)throw Error('Playback identity verification failed.');
writeFileSync(path,JSON.stringify({enabled:true,baseUrl:admin.baseUrl,mediaRoot:admin.mediaRoot||'/media/movies',
 userId:user.Id,token:session.AccessToken,ownerEmail:'borispitel1@gmail.com',publicOrigin:'https://movies.painterreference.com',
 maxSessions:3,maxBitrate:8000000},null,2));
console.log('Restricted internal playback identity created and verified; private configuration saved.');
