#!/usr/bin/env bash
# Petshiwu: music-only Shorts, one every 2 hours, all day. No VO. No schedule.
# Gaps use wall-clock deadlines (chunked) so a paused cloud VM resumes posting.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/petshiwu-loop.log
STATE_DIR=out
DAILY_CAP=12          # every 2h across 24h
GAP_SEC=7200          # 2 hours between posts
PYTHON="${PYTHON:-/tmp/ytvenv/bin/python}"
ENV_FILE="${ENV_FILE:-.env}"

mkdir -p "$STATE_DIR" /opt/cursor/artifacts
echo "pet loop start $(date -u +%Y-%m-%dT%H:%M:%SZ) cap=$DAILY_CAP gap=2h voiceover=false wallclock=1" | tee -a "$LOG"

et_day() { TZ=America/New_York date +%F; }

count_today() {
  local day mark
  day=$(et_day)
  mark="$STATE_DIR/pet-day-$day.count"
  if [ -f "$mark" ]; then cat "$mark"; else echo 0; fi
}

bump_today() {
  local day mark n
  day=$(et_day)
  mark="$STATE_DIR/pet-day-$day.count"
  n=$(count_today)
  echo $((n + 1)) > "$mark"
}

wait_gap() {
  local secs="$1"
  local why="$2"
  local deadline
  deadline=$(( $(date +%s) + secs ))
  echo "$why — until $(date -u -d "@$deadline" +%Y-%m-%dT%H:%M:%SZ) ($(date -u +%Y-%m-%dT%H:%M:%SZ))" | tee -a "$LOG"
  LOG="$LOG" bash scripts/wait-wallclock.sh "$deadline" "pet $why" 60
}

sleep_until_next_et_day() {
  local secs
  secs=$(python3 - <<PY
import datetime
from zoneinfo import ZoneInfo
tz = ZoneInfo("America/New_York")
now = datetime.datetime.now(tz)
nxt = (now + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
print(max(60, int((nxt - now).total_seconds())))
PY
)
  wait_gap "$secs" "day complete — wait until next ET midnight"
}

while true; do
  DAY=$(et_day)
  N=$(count_today)
  echo "=== pet day=$DAY posted=$N/$DAILY_CAP $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" | tee -a "$LOG"

  if [ "$N" -ge "$DAILY_CAP" ]; then
    sleep_until_next_et_day
    continue
  fi

  if node scripts/publish-petshiwu-live.mjs --count 1 --privacy public --python "$PYTHON" --env "$ENV_FILE" >>"$LOG" 2>&1; then
    bump_today
    N=$(count_today)
    echo "post ok — day count now $N/$DAILY_CAP" | tee -a "$LOG"
  else
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      wait_gap "$GAP_SEC" "quota — wait 2h then retry (no daily slot burned)"
    else
      wait_gap "$GAP_SEC" "fail — wait 2h then retry (no daily slot burned)"
    fi
    continue
  fi

  if [ "$N" -ge "$DAILY_CAP" ]; then
    sleep_until_next_et_day
  else
    wait_gap "$GAP_SEC" "gap 2h until next Petshiwu Short"
  fi
done
