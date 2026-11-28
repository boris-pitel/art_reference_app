#!/usr/bin/env bash
set -euo pipefail
# Runpod's SSH sessions do not inherit the container's startup environment.
if [[ -r /etc/rp_environment ]]; then source /etc/rp_environment; fi
trial_dir=/workspace/frame-search-ai-trial
mkdir -p "$trial_dir"
if [[ "${RUNPOD_POD_ID:-}" != "c6kq1o9s5stqfr" ]]; then
  echo 'Unexpected Pod identity; no guard installed.' >&2
  exit 1
fi
# Verify the existing Pod-scoped API access without displaying account data.
runpodctl get pod "$RUNPOD_POD_ID" > /dev/null
if [[ -f "$trial_dir/stop-guard.pid" ]] && kill -0 "$(cat "$trial_dir/stop-guard.pid")" 2>/dev/null; then
  echo 'Existing three-hour stop guard is active.'
  exit 0
fi
nohup bash -c 'sleep 10800; exec runpodctl stop pod "$RUNPOD_POD_ID"' > "$trial_dir/stop-guard.log" 2>&1 < /dev/null &
echo $! > "$trial_dir/stop-guard.pid"
date -u '+Guard installed at %Y-%m-%dT%H:%M:%SZ; stop requested after three hours.'
