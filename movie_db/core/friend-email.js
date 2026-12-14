// Tells a member by email that somebody asked to be their friend. The person asking is never told whether it was sent,
// because that would reveal who has an account.
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function createFriendEmail({enabled,deliver,origin}){
 return async function send(from,to){
  if(!enabled())return false;
  const link=String(origin()||'').replace(/\/+$/,'')+'/friends',subject=`${from} wants to be your friend on Kino Lantern`;
  const text='Friends can recommend films to each other. They cannot see your Favorites, watched films or categories.';
  const outro='If you do not know this person, you can decline or ignore the request. They are not told.';
  await deliver({to,subject,text:[`${subject}.`,'',text,'',`Accept or decline: ${link}`,'',outro].join('\n'),
   html:`<div style="font-family:Georgia,serif;max-width:560px;color:#222"><p>${escapeHtml(subject)}.</p><p>${text}</p><p><a href="${escapeHtml(link)}" style="background:#222;color:#fff;padding:8px 14px;border-radius:4px;text-decoration:none">Accept or decline</a></p><p style="color:#666">${outro}</p></div>`});
  return true;
 };
}
