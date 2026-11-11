#!/usr/bin/env bash
# Petshiwu: every 2 hours upload one music-only Short (your provided track), NO schedule.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/petshiwu-loop.log
echo "pet loop start $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"

# align to even ET hour roughly via UTC sleep 2h cadence
for i in $(seq 1 84); do
  echo "=== pet cycle $i $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"
  if node scripts/publish-petshiwu-live.mjs --count 1 --privacy public --python /tmp/ytvenv/bin/python --env .env >>"$LOG" 2>&1; then
    echo "cycle $i ok" | tee -a "$LOG"
  else
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      echo "cycle $i quota — sleep 2h" | tee -a "$LOG"
    else
      echo "cycle $i fail — retry in 2h" | tee -a "$LOG"
    fi
  fi
  [ "$i" -lt 84 ] && sleep 7200
done
echo "pet loop done $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
