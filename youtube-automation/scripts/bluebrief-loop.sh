#!/usr/bin/env bash
# Live Blue Brief: every 2 hours fetch hottest headline and upload PUBLIC now.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-loop.log
GAP_SEC=7200          # 2 hours between posts
echo "loop start $(date -u +%Y-%m-%dT%H:%M:%SZ) gap=2h" | tee -a "$LOG"

# Align to next even UTC hour (:00), then run forever-ish
align_to_two_hours() {
  local now wait
  now=$(date +%s)
  # seconds until next even-hour boundary (0,2,4,...,22)
  wait=$(python3 - <<'PY'
import datetime
now = datetime.datetime.now(datetime.timezone.utc)
hour = now.hour
# next even hour
nxt_hour = hour + (2 - (hour % 2)) if (hour % 2) else hour + 2
day_add = 0
if nxt_hour >= 24:
    nxt_hour -= 24
    day_add = 1
nxt = (now + datetime.timedelta(days=day_add)).replace(
    hour=nxt_hour, minute=0, second=0, microsecond=0
)
# if we landed on "same even hour" at exactly :00, still wait full 2h unless just started
print(max(1, int((nxt - now).total_seconds())))
PY
)
  if [ "$wait" -gt 0 ] && [ "$wait" -lt "$GAP_SEC" ]; then
    echo "align sleep ${wait}s to next 2h boundary" | tee -a "$LOG"
    sleep "$wait"
  fi
}

align_to_two_hours

while true; do
  echo "=== LIVE $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"
  if node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --stagger-min 0 --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1; then
    echo "ok — gap 2h until next Blue Brief Short" | tee -a "$LOG"
  else
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      echo "quota — sleep 2h then retry" | tee -a "$LOG"
    else
      echo "failed — sleep 2h then retry" | tee -a "$LOG"
    fi
  fi
  sleep "$GAP_SEC"
done
