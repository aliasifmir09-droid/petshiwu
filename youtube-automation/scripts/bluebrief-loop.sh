#!/usr/bin/env bash
# Live Blue Brief: every 2 hours fetch hottest headline and upload PUBLIC now.
# Gaps use wall-clock deadlines (chunked) so a paused cloud VM resumes posting.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-loop.log
GAP_SEC=7200          # 2 hours between posts
echo "loop start $(date -u +%Y-%m-%dT%H:%M:%SZ) gap=2h wallclock=1" | tee -a "$LOG"

wait_gap() {
  local secs="$1"
  local why="$2"
  local deadline
  deadline=$(( $(date +%s) + secs ))
  echo "$why — until $(date -u -d "@$deadline" +%Y-%m-%dT%H:%M:%SZ) ($(date -u +%Y-%m-%dT%H:%M:%SZ))" | tee -a "$LOG"
  LOG="$LOG" bash scripts/wait-wallclock.sh "$deadline" "bb $why" 60
}

# Align to next even UTC hour (:00), then run forever
align_to_two_hours() {
  local wait
  wait=$(python3 - <<'PY'
import datetime
now = datetime.datetime.now(datetime.timezone.utc)
hour = now.hour
nxt_hour = hour + (2 - (hour % 2)) if (hour % 2) else hour + 2
day_add = 0
if nxt_hour >= 24:
    nxt_hour -= 24
    day_add = 1
nxt = (now + datetime.timedelta(days=day_add)).replace(
    hour=nxt_hour, minute=0, second=0, microsecond=0
)
print(max(1, int((nxt - now).total_seconds())))
PY
)
  if [ "$wait" -gt 0 ] && [ "$wait" -lt "$GAP_SEC" ]; then
    wait_gap "$wait" "align to next 2h boundary"
  fi
}

# On restart after a long pause: post NOW (skip align) so the channel catches up.
if [ "${SKIP_ALIGN:-0}" = "1" ]; then
  echo "SKIP_ALIGN=1 — post immediately" | tee -a "$LOG"
else
  align_to_two_hours
fi

while true; do
  echo "=== LIVE $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"
  if node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1; then
    wait_gap "$GAP_SEC" "ok — gap 2h until next Blue Brief Short"
  else
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      wait_gap "$GAP_SEC" "quota — wait 2h then retry"
    else
      wait_gap "$GAP_SEC" "failed — wait 2h then retry"
    fi
  fi
done
