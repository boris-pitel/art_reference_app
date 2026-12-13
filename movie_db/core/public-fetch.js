import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable, pipeline } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

const blocked = new BlockList();
for (const [network, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(network, prefix, 'ipv4');
// Only global unicast IPv6 is public, without its documentation and IPv4-tunnelling ranges.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(network, prefix, 'ipv6');

export function isPrivateAddress(address) {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family === 6) return !globalV6.check(address, 'ipv6') || blocked.check(address, 'ipv6');
  return true;
}

// Name lookup for one connection. The socket connects to the very address returned here,
// so a name cannot pass the check and then resolve to a private address (DNS rebinding).
// IPv4 only: home devices can have public IPv6 addresses.
export function publicLookup(resolve = dnsLookup) {
  return (host, options, callback) => resolve(host, { family: 4, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(({ address, family }) => family !== 4 || isPrivateAddress(address))) {
      return callback(Object.assign(new Error('This address is not public.'), { code: 'EPRIVATE' }));
    }
    if (options?.all) callback(null, addresses);
    else callback(null, addresses[0].address, 4);
  });
}

// A GET that never follows redirects and only ever connects to a public address.
export function publicFetch(raw, { headers = {}, signal, resolve } = {}) {
  return new Promise((done, fail) => {
    const url = new URL(raw);
    // Sockets skip the lookup for literal addresses, so those are refused here.
    if (!['http:', 'https:'].includes(url.protocol) || isIP(url.hostname.replace(/^\[|\]$/g, ''))) throw new Error('Only public web addresses can be opened.');
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      agent: false, signal, lookup: publicLookup(resolve), headers: { ...headers, 'Accept-Encoding': 'gzip, deflate, br' },
    }, response => {
      const status = response.statusCode, encoding = (response.headers['content-encoding'] || '').toLowerCase();
      const decoder = { gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress }[encoding]?.();
      const body = decoder ? pipeline(response, decoder, () => {}) : response;
      try {
        const empty = [204, 205, 304].includes(status);
        if (empty) response.resume();
        done(new Response(empty ? null : Readable.toWeb(body), { status,
          headers: Object.entries(response.headers).filter(([, value]) => typeof value === 'string') }));
      } catch (error) { request.destroy(); fail(error); }
    });
    request.on('error', fail);
    request.end();
  });
}
