export function isSameOriginWrite(headers, publicOrigin = '') {
 const host = headers.host;
 if (!host || headers['sec-fetch-site'] === 'cross-site' || headers['content-type'] !== 'application/json') return false;
 if (!headers.origin) return true;
 if (headers.origin === `http://${host}`) return true;
 if (!publicOrigin) return false;
 const configured = new URL(publicOrigin);
 return configured.protocol === 'https:' && configured.host === host && headers.origin === configured.origin;
}
