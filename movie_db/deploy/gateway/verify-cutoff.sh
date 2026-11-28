#!/bin/bash
set -euo pipefail
# Controlled transport-only check; never change persistent vnStat counters.
restore() {
    /usr/bin/python3 /usr/local/sbin/frame-quota
    systemctl start frame-quota.timer
}
trap restore EXIT
systemctl stop frame-quota.timer
systemctl stop frame-media.service
login=$(curl --fail --silent --output /dev/null --write-out '%{http_code}' https://movies.painterreference.com/login)
media=$(curl --silent --output /dev/null --write-out '%{http_code}' https://movies.painterreference.com/api/playback/player.js)
test "$login" = 200
test "$media" = 503
printf 'Cutoff verified: Frame login %s; stopped media transport %s\n' "$login" "$media"
