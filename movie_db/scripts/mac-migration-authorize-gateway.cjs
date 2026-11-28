const fs=require('node:fs'),{spawnSync}=require('node:child_process');
const key=fs.readFileSync('data/mac-migration/mac-tunnel.pub','utf8').trim();if(!/^ssh-ed25519 [A-Za-z0-9+/=]+ frame-mac-migration$/.test(key))throw Error('Invalid public key');
const line='restrict,port-forwarding,permitlisten="127.0.0.1:14328",permitlisten="127.0.0.1:14329" '+key;
const script=`set -eu
sudo -n cp -p /home/frametunnel/.ssh/authorized_keys /home/frametunnel/.ssh/authorized_keys.before-mac-$(date +%s)
if ! sudo -n grep -qF '${key}' /home/frametunnel/.ssh/authorized_keys; then printf '%s\\n' '${line}' | sudo -n tee -a /home/frametunnel/.ssh/authorized_keys > /dev/null; fi
sudo -n chown frametunnel:frametunnel /home/frametunnel/.ssh/authorized_keys
sudo -n chmod 600 /home/frametunnel/.ssh/authorized_keys
echo 'Dedicated Mac key enabled only for private listeners 14328 and 14329'
`;
const r=spawnSync('ssh',['-i','data/gateway/lightsail.pem','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=data/gateway/known_hosts','ubuntu@52.3.81.186','sh','-s'],{input:script,encoding:'utf8',windowsHide:true});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
