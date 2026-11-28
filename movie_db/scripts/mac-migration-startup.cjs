const {spawnSync}=require('node:child_process');
const root='/Users/dpitel/FrameTrial-20261124',node=root+'/runtime/node-v22.23.2-darwin-x64/bin/node';
const jobs=[['catalogue','start-migration.mjs'],['playback','playback/service.js']];
let script=`set -eu\nmkdir -p "$HOME/Library/LaunchAgents"\nchmod 700 '${root}'\n`;
for(const [name,entry] of jobs){const label='org.frame.migration.'+name;
 script+=`cat > "$HOME/Library/LaunchAgents/${label}.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-s</string><string>${node}</string><string>${root}/app/${entry}</string></array>
<key>WorkingDirectory</key><string>${root}/app</string>
<key>EnvironmentVariables</key><dict><key>FRAME_SYNOLOGY_ROOT</key><string>/Volumes/family share/movies</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>${root}/${name}-launchd.log</string>
<key>StandardErrorPath</key><string>${root}/${name}-launchd.error.log</string>
</dict></plist>
PLIST
plutil -lint "$HOME/Library/LaunchAgents/${label}.plist"
`;
}
script+=`for entry in migration playback; do
 if test -f '${root}/'"$entry"'.pid'; then
  pid=$(cat '${root}/'"$entry"'.pid')
  case "$pid" in ''|*[!0-9]*) exit 1;; esac
  command=$(ps -p "$pid" -o command= || true)
  case "$command" in *start-migration.mjs*|*playback/service.js*) kill "$pid";; esac
 fi
done
sleep 2
`;
for(const [name] of jobs){const label='org.frame.migration.'+name;script+=`launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/${label}.plist"\n`;}
script+=`sleep 5\ncurl -fsS http://127.0.0.1:4318/api/auth/config\nprintf '\\nStartup agents:\\n'\nlaunchctl list | grep org.frame.migration\n`;
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','dpitel@192.168.1.62','sh','-s'],{input:script,encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
