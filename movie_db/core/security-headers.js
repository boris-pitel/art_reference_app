// Browser-side protections sent with every Frame response.
export function contentSecurityPolicy(){
 return ["default-src 'self'","script-src 'self'","style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com",
  // Posters come from many providers.
  "img-src 'self' data: https:","connect-src 'self'","object-src 'none'","base-uri 'none'","form-action 'self'","frame-ancestors 'none'"].join('; ');
}
export function setSecurityHeaders(req,res,publicOrigin){
 res.setHeader('Content-Security-Policy',contentSecurityPolicy());
 res.setHeader('X-Frame-Options','DENY');
 // Only for the public address, so a local address is never forced to HTTPS.
 let origin;try{origin=new URL(publicOrigin);}catch{}
 if(origin?.protocol==='https:'&&req.headers.host===origin.host)res.setHeader('Strict-Transport-Security','max-age=31536000');
}
