import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const key=readFileSync('data/mac-trial/ssh/frame-mac.pub','utf8').trim();
if(!/^ssh-ed25519 [A-Za-z0-9+/=]+ frame-mac-trial$/.test(key))throw Error('Invalid trial public key');
const command='curl -fsS http://192.168.1.85:4328/setup.sh | sh';
const script=`#!/bin/sh
set -eu
if [ "$(id -un)" != "dpitel" ]; then echo 'Please run as the Mac user dpitel.'; exit 1; fi
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
touch "$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
grep -qxF '${key}' "$HOME/.ssh/authorized_keys" || printf '%s\\n' '${key}' >> "$HOME/.ssh/authorized_keys"
echo 'Frame trial SSH access is ready. Return to the chat and say ready.'
`;
const html=`<!doctype html><meta charset="utf-8"><title>Frame Mac trial</title><style>body{font:20px system-ui;max-width:760px;margin:60px auto;padding:24px;line-height:1.6}textarea{width:100%;font:18px monospace;padding:12px;height:80px}button{font:20px system-ui;padding:12px}</style><h1>Connect your Mac for the Frame trial</h1><p>This adds one dedicated SSH key for the Frame trial to the Mac account <b>dpitel</b>. It does not install Frame, change your password, or switch the public website.</p><ol><li>Select and copy the command below (⌘C).</li><li>Open Terminal on this Mac.</li><li>Paste (⌘V) and press Return.</li><li>Return to the chat and say <b>ready</b>.</li></ol><textarea readonly onclick="this.select()">${command}</textarea><p>The setup grants SSH access to this Mac account. The private key stays on your Windows computer. This page serves only that public key and setup instructions.</p>`;
const server=createServer((req,res)=>{
 const address=req.socket.remoteAddress?.replace('::ffff:','');
 if(!['192.168.1.62','192.168.1.85','127.0.0.1'].includes(address)){res.writeHead(403);return res.end('This setup page is restricted to your computers.');}
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'){res.writeHead(405);return res.end();}
 if(req.url==='/setup.sh'){res.setHeader('Content-Type','text/plain');return res.end(script);}
 if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
 res.writeHead(404);res.end();
});
server.listen(4328,'192.168.1.85',()=>console.log('Mac setup page: http://192.168.1.85:4328'));
setTimeout(()=>server.close(),60*60*1000).unref();
