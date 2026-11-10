#!/usr/bin/env bash
# Live Blue Brief: every 30 minutes fetch hottest headline and upload PUBLIC now.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-loop.log
echo "loop start $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"

# Align to next :00/:30 boundary, then run forever-ish (48 cycles ≈ 24h)
align_to_half_hour() {
  local now min wait
  now=$(date +%s)
  min=$(date +%M)
  # seconds into current half-hour
  local sec_into=$(( (10#$min % 30) * 60 + 10#$(date +%S) ))
  wait=$(( 1800 - sec_into ))
  if [ "$wait" -gt 0 ] && [ "$wait" -lt 1800 ]; then
    echo "align sleep ${wait}s to next half-hour" | tee -a "$LOG"
    sleep "$wait"
  fi
}

align_to_half_hour

for i in $(seq 1 96); do
  echo "=== cycle $i LIVE $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"
  if node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --stagger-min 0 --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1; then
    echo "cycle $i ok" | tee -a "$LOG"
  else
    # If quota, back off 2 hours then resume trying every 30m
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      echo "cycle $i quota — sleep 2h then continue" | tee -a "$LOG"
      sleep 7200
      continue
    fi
    echo "cycle $i failed — retry in 30m" | tee -a "$LOG"
  fi
  if [ "$i" -lt 96 ]; then
    sleep 1800
  fi
done
echo "loop done $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
