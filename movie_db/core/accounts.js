import {readFileSync} from 'node:fs';
import {describeDevice} from './activity-details.js';
const signInDetails=(req,user)=>({method:req.method,path:(req.url||'').split('?')[0],device:describeDevice(req.headers?.['user-agent']),...(user?.method?{signInMethod:user.method}:{})});
import {createHash} from 'node:crypto';
import {createAccountSessions} from './account-sessions.js';
import {createAccountProvider} from './account-provider.js';
import {isSameOriginWrite} from './request-origin.js';
import {createApprovals} from './account-approvals.js';
import {createMembership} from './membership.js';
import {createAccountRemoval} from './account-removal.js';
import {clientAddress} from './client-address.js';
const fail=(message,statusCode)=>Object.assign(new Error(message),{statusCode});
export function isLocalAccountRequest(req){return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host||'')&&!Object.keys(req.headers).some(k=>k.startsWith('cf-')||k.startsWith('x-forwarded-')||k==='forwarded');}
export function createAccounts(db,{configPath,config:injected,provider:injectedProvider,verifyLegacy,ownerEmail='',grantsPath,onApprovalRequest=()=>{},now=Date.now}={}){
 const sessions=createAccountSessions(db,{now});let provider,providerKey;
 db.exec('CREATE TABLE IF NOT EXISTS frame_auth_limits(key TEXT PRIMARY KEY,started INTEGER NOT NULL,attempts INTEGER NOT NULL)');
 db.exec('CREATE TABLE IF NOT EXISTS frame_account_bindings(email TEXT PRIMARY KEY,provider_id TEXT NOT NULL,verified_at INTEGER NOT NULL)');
 const approvals=createApprovals(db,{ownerEmail,now}),membership=createMembership(db,{ownerEmail,grantsPath,now});
 function bind(user){db.prepare('INSERT INTO frame_account_bindings VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET provider_id=excluded.provider_id,verified_at=excluded.verified_at').run(user.email,user.providerId,now());}
 function config(){if(injected)return injected;try{const value=JSON.parse(readFileSync(configPath,'utf8'));if(!['hybrid','frame'].includes(value.mode))return {mode:'cloudflare'};return value;}catch(e){if(e.code==='ENOENT')return {mode:'cloudflare'};throw fail('The account configuration needs attention.',503);}}
 function accountProvider(){if(injectedProvider)return injectedProvider;const c=config(),key=JSON.stringify([c.url,c.key,c.publicOrigin]);if(providerKey!==key){provider=createAccountProvider({url:c.url,key:c.key,publicOrigin:c.publicOrigin});providerKey=key;}return provider;}
 function limit(req,email,action){const at=now(),window=10*60000;db.prepare('DELETE FROM frame_auth_limits WHERE started<?').run(at-window);const address=clientAddress(req);
  // Password guesses are limited per visitor, with a wider cap per account, so a stranger cannot easily lock a person out.
  const keys=[[`ip:${address}`,60],...(!email?[]:action==='login'?[[`email:login:${email}:${address}`,10],[`email:login:${email}`,50]]:[[`email:${action}:${email}`,10]])];
  for(const [raw,max] of keys){const key=createHash('sha256').update(raw).digest('hex'),row=db.prepare('SELECT * FROM frame_auth_limits WHERE key=?').get(key);if(row&&row.attempts>=max)throw fail('Too many attempts. Please wait ten minutes and try again.',429);db.prepare('INSERT INTO frame_auth_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1').run(key,at);}}
 function issue(res,req,user){
  if(!approvals.approved(user.email)){approvals.request(user.email);onApprovalRequest();return {approvalRequired:true,message:'Your account is verified. The library owner needs to approve it before you can use Kino Lantern. Please sign in again after that.'};}
  const result=sessions.issue(user.email,{secure:!isLocalAccountRequest(req),details:signInDetails(req,user)});res.setHeader('Set-Cookie',result.cookie);return {signedIn:true,user:{email:user.email},expiresAt:result.expiresAt};}
 return {
  approvals,membership,remove:createAccountRemoval(db,{ownerEmail,membership,grantsPath,now}),
  get mode(){return config().mode;},
  get publicOrigin(){return config().publicOrigin;},
  async identify(req,legacy){const current=sessions.identify(req);if(current)return current;if(config().mode==='frame'&&!isLocalAccountRequest(req))throw fail('Please sign in to Kino Lantern.',401);return legacy(req);},
  async handle(req,res,path){const c=config();if(path==='/api/auth/config'&&req.method==='GET')return {enabled:c.mode!=='cloudflare',mode:c.mode,note:c.note||''};
   if(path==='/api/auth/session'&&req.method==='GET'){const user=sessions.identify(req);return {user:user?{email:user.email}:null,mode:c.mode};}
   if(req.method!=='POST')throw fail('Method not allowed',405);
   if(!req.headers.origin||!isSameOriginWrite(req.headers,c.publicOrigin))throw fail('Only same-origin account requests are allowed.',403);
   if(path==='/api/auth/logout'){res.setHeader('Set-Cookie',sessions.revoke(req,{secure:!isLocalAccountRequest(req),details:signInDetails(req)}));return {signedOut:true};}
   if(c.mode==='cloudflare')throw fail('Kino Lantern accounts are not enabled yet.',503);
   const action=path.split('/').pop();if(!['login','register','recover','confirm','reset','reset-code'].includes(action))throw fail('Account route not found',404);
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192)throw fail('Account request is too large.',413);chunks.push(chunk);}let body;try{body=JSON.parse(Buffer.concat(chunks));if(!body||typeof body!=='object'||Array.isArray(body))throw Error();}catch{throw fail('Invalid account request.',400);}
   const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
   if(['login','register','recover','reset-code'].includes(action)&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))throw fail('Enter a valid email address.',400);
   if(['login','register','reset','reset-code'].includes(action)&&(typeof body.password!=='string'||body.password.length>(1024)||body.password.length<(action==='login'?1:10)))throw fail('Use a password of at least 10 characters.',400);
   if(action==='reset-code'&&(typeof body.code!=='string'||!/^\d{6,8}$/.test(body.code)))throw fail('Enter the complete code from your email.',400);
   if(['confirm','reset'].includes(action)&&(typeof body.accessToken!=='string'||body.accessToken.length>6000||!body.accessToken))throw fail('This email link is invalid or expired.',400);
   limit(req,email,action);const p=accountProvider();
   if(action==='register')return p.register(email,body.password);
   if(action==='recover')return p.recover(email);
   if(action==='reset-code'){const user=await p.resetCode(email,body.code,body.password);bind(user);sessions.revokeAll(user.email);return issue(res,req,user);}
   if(action==='reset'){const user=await p.reset(body.accessToken,body.password);bind(user);sessions.revokeAll(user.email);return issue(res,req,user);}
   const user=action==='login'?await p.login(email,body.password):await p.confirm(body.accessToken);
   if(action==='login'&&db.prepare('SELECT provider_id FROM frame_account_bindings WHERE email=?').get(user.email)?.provider_id!==user.providerId){
    let prior;try{prior=await verifyLegacy?.(req);}catch{}
    if(prior?.email===user.email)bind(user);else return p.verifyEmail(user.email);
   }
   if(action==='confirm')bind(user);return issue(res,req,user);
  }
 };
}
