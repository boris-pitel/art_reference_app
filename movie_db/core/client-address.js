import {isIP} from 'node:net';
// The visitor's address for rate limits. The gateway reaches Frame through a loopback tunnel and always
// overwrites X-Forwarded-For, so that header is trusted only on loopback connections.
export function clientAddress(req){
 const socket=req.socket.remoteAddress||'';
 let address=socket;
 if(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(socket)){
  const forwarded=(req.headers['x-forwarded-for']||'').split(',').at(-1).trim();
  if(isIP(forwarded))address=forwarded;
 }
 if(isIP(address)!==6)return address;
 // One home or server normally controls a whole IPv6 /64, so it counts as one visitor.
 const [head,tail]=new URL(`http://[${address}]/`).hostname.slice(1,-1).split('::');
 const left=head?head.split(':'):[],right=tail?tail.split(':'):[];
 const groups=tail===undefined?left:[...left,...Array(8-left.length-right.length).fill('0'),...right];
 return groups.slice(0,4).join(':')+'::/64';
}
