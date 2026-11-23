#!/usr/bin/env bash
# Petshiwu: music-only Shorts, one every 2 hours, all day. No VO. No schedule.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/petshiwu-loop.log
STATE_DIR=out
DAILY_CAP=12          # every 2h across 24h
GAP_SEC=7200          # 2 hours between posts
START_HOUR_ET=0       # run around the clock (no morning gate)
PYTHON="${PYTHON:-/tmp/ytvenv/bin/python}"
ENV_FILE="${ENV_FILE:-.env}"

mkdir -p "$STATE_DIR" /opt/cursor/artifacts
echo "pet loop start $(date -u +%Y-%m-%dT%H:%M:%SZ) cap=$DAILY_CAP gap=2h voiceover=false" | tee -a "$LOG"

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
  echo "day complete — sleep ${secs}s until next ET midnight" | tee -a "$LOG"
  sleep "$secs"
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
      echo "quota — sleep 2h then retry (does not burn daily slot)" | tee -a "$LOG"
    else
      echo "fail — sleep 2h then retry (does not burn daily slot)" | tee -a "$LOG"
    fi
    sleep "$GAP_SEC"
    continue
  fi

  if [ "$N" -ge "$DAILY_CAP" ]; then
    sleep_until_next_et_day
  else
    echo "gap 2h until next Petshiwu Short" | tee -a "$LOG"
    sleep "$GAP_SEC"
  fi
done
