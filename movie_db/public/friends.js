import {trackFrameActivity} from './activity.js';
const $=id=>document.getElementById(id);
const node=(tag,value,cls)=>{const el=document.createElement(tag);if(value!=null)el.textContent=value;if(cls)el.className=cls;return el;};
const day=at=>new Date(at).toLocaleDateString(undefined,{dateStyle:'medium'});
let busy=false;
async function request(url,options){
 return trackFrameActivity(async()=>{const response=await fetch(url,options),data=await response.json().catch(()=>({}));
  if(response.status===401){location.assign('/login?next=/friends');throw Error('Please sign in to Kino Lantern.');}
  if(!response.ok)throw Error(data.error||'Something went wrong. Please try again.');return data;});
}
function render(data){
 const button=(label,action,email,primary)=>{const b=node('button',label,primary?'watchlist-button':'text-button');b.type='button';b.setAttribute('aria-label',`${label}: ${email}`);b.onclick=()=>act(action,email);return b;};
 const fill=(id,rows,note,buttons)=>$(id).replaceChildren(...rows.map(row=>{const item=node('li'),text=node('div');text.append(node('strong',row.email),node('span',note(row)));const actions=node('div',null,'friend-actions');actions.append(...buttons(row.email));item.append(text,actions);return item;}));
 fill('incoming',data.incoming,row=>'Asked '+day(row.at),email=>[button('Accept','accept',email,true),button('Decline','decline',email)]);
 fill('friends',data.friends,row=>'Friends since '+day(row.since),email=>[button('Remove','remove',email)]);
 fill('outgoing',data.outgoing,row=>'Sent '+day(row.at)+' · no answer yet',email=>[button('Withdraw','withdraw',email)]);
 $('incoming-section').hidden=!data.incoming.length;$('outgoing-section').hidden=!data.outgoing.length;
 $('friends-section').hidden=false;$('friends-empty').hidden=!!data.friends.length;
 const waiting=data.incoming.length;$('tab-friends').textContent=waiting?`Friends · ${waiting} ${waiting===1?'request':'requests'}`:'Friends';
}
async function act(action,email){
 if(busy)return false;
 if(action==='remove'&&!confirm(`Remove ${email} from your friends? You will disappear from their list too.`))return false;
 busy=true;$('friend-status').textContent='Saving…';
 try{const result=await request('/api/friends/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});render(result);$('friend-status').textContent=result.message;return true;}
 catch(error){$('friend-status').textContent=error.message;return false;}
 finally{busy=false;}
}
$('friend-form').onsubmit=async event=>{event.preventDefault();if(await act('request',$('friend-email').value.trim()))$('friend-email').value='';};
try{render(await request('/api/friends'));$('friend-status').textContent='';}catch(error){$('friend-status').textContent=error.message;}
