#!/usr/bin/env python3
"""Conservative operational guard, not an AWS billing guarantee.

Counts RX+TX on all non-loopback interfaces. vnStat persists across reboots.
Stops the separate video transport, terminating active media connections while
leaving Frame browsing available. Invalid/stale statistics fail closed.
"""
import datetime
import json
import pathlib
import subprocess

ALLOWANCE = 3_000_000_000_000
RESERVE = 50_000_000_000
CUTOFF = int(ALLOWANCE * .90)
WARNING = int(ALLOWANCE * .80)
STATE = pathlib.Path('/var/lib/frame-gateway/quota.json')

def decision(document, now):
    used = 0
    interfaces = [i for i in document.get('interfaces', []) if i.get('name') != 'lo']
    if not interfaces:
        raise ValueError('No persistent interface statistics available')
    for interface in interfaces:
        updated = interface.get('updated', {}).get('timestamp', 0)
        if now.timestamp() - updated > 180 or updated > now.timestamp() + 60:
            raise ValueError('Traffic statistics are stale')
        for month in interface.get('traffic', {}).get('month', []):
            if month['date']['year'] == now.year and month['date']['month'] == now.month:
                used += month['rx'] + month['tx']
    return {'month': now.strftime('%Y-%m'), 'observedBytes': used,
            'reservedBytes': RESERVE, 'allowanceBytes': ALLOWANCE,
            'warning': used + RESERVE >= WARNING,
            'blocked': used + RESERVE >= CUTOFF}

def main():
    now = datetime.datetime.now(datetime.timezone.utc)
    try:
        document = json.loads(subprocess.check_output(['vnstat', '--json', 'm'], timeout=5))
        state = decision(document, now)
    except Exception:
        state = {'month': now.strftime('%Y-%m'), 'blocked': True,
                 'error': 'Traffic statistics unavailable; streaming paused'}
    state['checkedAt'] = now.isoformat()
    # A partial/corrupt write must not look like usable traffic data.
    temporary = STATE.with_suffix('.tmp')
    temporary.write_text(json.dumps(state) + '\n')
    temporary.replace(STATE)
    subprocess.run(['systemctl', 'stop' if state['blocked'] else 'start', 'frame-media.service'], check=True)
    print(json.dumps(state))

if __name__ == '__main__':
    main()
