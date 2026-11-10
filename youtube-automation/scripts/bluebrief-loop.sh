#!/usr/bin/env bash
set -euo pipefail
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-loop.log
echo "loop start $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
# ~48 cycles = 24 hours
for i in $(seq 1 48); do
  echo "=== cycle $i $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"
  node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1 || echo "cycle $i failed" | tee -a "$LOG"
  if [ "$i" -lt 48 ]; then
    sleep 1800
  fi
done
echo "loop done $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
