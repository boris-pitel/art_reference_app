import {createPublicKey, verify} from 'node:crypto';

const defaultTeam = 'rapid-wave-7ad6.cloudflareaccess.com';
const defaultAudience = 'd02bd906a7abcf604a120fff0e6b20c83a5ab9239d6866dbfc5c137ba67fe2b5';
export const localOwnerEmail = 'borispitel1@gmail.com';
const failure = (message, statusCode = 401) => Object.assign(new Error(message), {statusCode});

export function createUserIdentity({teamDomain = process.env.CF_ACCESS_TEAM_DOMAIN || defaultTeam,
  audience = process.env.CF_ACCESS_AUD || defaultAudience,
  localEmail = process.env.LOCAL_USER_EMAIL || localOwnerEmail,
  fetchKeys = async url => {
    const response = await fetch(url, {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Could not fetch Access keys');
    return response.json();
  }, now = () => Date.now()} = {}) {
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain) || !audience) throw new Error('Invalid Cloudflare Access configuration');
  const issuer = `https://${teamDomain}`;
  let keys = [], refreshed = 0, pending;
  async function publicKeys() {
    if (refreshed && now() - refreshed < 300000) return keys;
    if (!pending) pending = (async () => {
      try {
        const data = await fetchKeys(`${issuer}/cdn-cgi/access/certs`);
        keys = data.keys.filter(key => key.kty === 'RSA').map(key => ({kid: key.kid, key: createPublicKey({key, format: 'jwk'})}));
        refreshed = now();
        return keys;
      } catch { throw failure('Sign-in verification is temporarily unavailable. Please try again.', 503); }
      finally { pending = undefined; }
    })();
    return pending;
  }
  return async req => {
    const token = req.headers['cf-access-jwt-assertion'];
    if (!token) {
      const localSocket = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '');
      const forwarded = Object.keys(req.headers).some(name => name.startsWith('cf-') || name.startsWith('x-forwarded-') || name === 'forwarded');
      if (localSocket && localHost && !forwarded) return {id: localEmail.trim().toLowerCase(), email: localEmail.trim().toLowerCase()};
      throw failure('Please sign in again to access your To Watch list.');
    }
    let parts, header, claims;
    try {
      if (typeof token !== 'string' || token.length > 20000) throw new Error();
      parts = token.split('.');
      if (parts.length !== 3 || parts.some(part => !/^[\w-]+$/.test(part))) throw new Error();
      header = JSON.parse(Buffer.from(parts[0], 'base64url'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
      const seconds = now() / 1000;
      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || claims.iss !== issuer ||
        !Array.isArray(claims.aud) || !claims.aud.includes(audience) ||
        !Number.isFinite(claims.exp) || claims.exp <= seconds ||
        !Number.isFinite(claims.iat) || claims.iat > seconds + 30 ||
        (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > seconds + 30)) ||
        typeof claims.email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(claims.email)) throw new Error();
    } catch { throw failure('Your sign-in has expired or is invalid. Please sign in again.'); }
    const key = (await publicKeys()).find(key => key.kid === header.kid);
    if (!key || !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key.key, Buffer.from(parts[2], 'base64url'))) {
      throw failure('Your sign-in could not be verified. Please sign in again.');
    }
    const email = claims.email.trim().toLowerCase();
    return {id: email, email};
  };
}
