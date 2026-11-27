#!/usr/bin/env bash
# Daily LinkedIn loop for Asif Ali: 3 text (word) posts only. No videos.
# Waits use wall-clock chunks so a paused cloud VM can resume posting.
set -euo pipefail
cd "$(dirname "$0")/.."
PYTHON="${PYTHON:-/tmp/ytvenv/bin/python}"
VIDEOS="${VIDEOS:-0}"
TEXTS="${TEXTS:-3}"
STAGGER_MIN="${STAGGER_MIN:-120}"  # 2 hours between every post
ENV_FILE="${ENV_FILE:-.env.linkedin}"
LOG_DIR="/opt/cursor/artifacts"
mkdir -p "$LOG_DIR" out/linkedin content/linkedin

echo "[linkedin-loop] start $(date -u +%Y-%m-%dT%H:%M:%SZ) videos=$VIDEOS texts=$TEXTS stagger=${STAGGER_MIN}m textOnly=true wallclock=1"

wait_secs() {
  local secs="$1"
  local why="$2"
  local deadline
  deadline=$(( $(date +%s) + secs ))
  echo "[linkedin-loop] $why — until $(date -u -d "@$deadline" +%Y-%m-%dT%H:%M:%SZ)"
  LOG="$LOG_DIR/linkedin-loop.log" bash scripts/wait-wallclock.sh "$deadline" "li $why" 60
}

while true; do
  DAY=$(TZ=America/New_York date +%F)
  MARK="out/linkedin/ran-$DAY.ok"
  if [[ -f "$MARK" ]]; then
    echo "[linkedin-loop] already ran $DAY — wait until tomorrow 08:00 ET"
  else
    echo "[linkedin-loop] publishing $DAY (3 text posts)"
    if node scripts/publish-linkedin-daily.mjs \
        --videos "$VIDEOS" \
        --texts "$TEXTS" \
        --python "$PYTHON" \
        --env "$ENV_FILE" \
        --stagger-min "$STAGGER_MIN" \
        2>&1 | tee -a "$LOG_DIR/linkedin-daily-$DAY.log"; then
      date -u +%Y-%m-%dT%H:%M:%SZ > "$MARK"
      echo "[linkedin-loop] done $DAY"
    else
      echo "[linkedin-loop] FAILED $DAY — retry in 30m"
      wait_secs 1800 "retry after fail"
      continue
    fi
  fi
  # Sleep until ~08:00 America/New_York next calendar day
  NEXT=$(python3 - <<'PY'
import datetime
from zoneinfo import ZoneInfo
tz = ZoneInfo("America/New_York")
now = datetime.datetime.now(tz)
nxt = (now + datetime.timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)
print(int(nxt.timestamp()))
PY
)
  NOW_EPOCH=$(date +%s)
  SLEEP=$(( NEXT - NOW_EPOCH ))
  if (( SLEEP < 60 )); then SLEEP=3600; fi
  wait_secs "$SLEEP" "until next 08:00 ET window"
done
