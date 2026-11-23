#!/usr/bin/env bash
# Daily LinkedIn loop for Asif Ali: 3–4 music-only videos + 3 text posts.
# NO voiceover. Ever.
set -euo pipefail
cd "$(dirname "$0")/.."
PYTHON="${PYTHON:-/tmp/ytvenv/bin/python}"
VIDEOS="${VIDEOS:-3}"   # set 4 for upper end of 3–4
TEXTS="${TEXTS:-3}"
STAGGER_MIN="${STAGGER_MIN:-120}"  # 2 hours between every post
ENV_FILE="${ENV_FILE:-.env.linkedin}"
LOG_DIR="/opt/cursor/artifacts"
mkdir -p "$LOG_DIR" out/linkedin content/linkedin

echo "[linkedin-loop] start $(date -u +%Y-%m-%dT%H:%M:%SZ) videos=$VIDEOS texts=$TEXTS stagger=${STAGGER_MIN}m voiceover=false musicOnly=true"

while true; do
  DAY=$(TZ=America/New_York date +%F)
  MARK="out/linkedin/ran-$DAY.ok"
  if [[ -f "$MARK" ]]; then
    echo "[linkedin-loop] already ran $DAY — sleep until tomorrow"
  else
    echo "[linkedin-loop] publishing $DAY"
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
      sleep 1800
      continue
    fi
  fi
  # Sleep until ~08:00 America/New_York next calendar day
  NOW_EPOCH=$(date +%s)
  NEXT=$(TZ=America/New_York date -d 'tomorrow 08:00' +%s 2>/dev/null || python3 - <<'PY'
import datetime, time, os
os.environ.setdefault('TZ','America/New_York')
time.tzset()
now=datetime.datetime.now()
nxt=(now+datetime.timedelta(days=1)).replace(hour=8,minute=0,second=0,microsecond=0)
print(int(nxt.timestamp()))
PY
)
  SLEEP=$(( NEXT - NOW_EPOCH ))
  if (( SLEEP < 60 )); then SLEEP=3600; fi
  echo "[linkedin-loop] sleeping ${SLEEP}s until next 08:00 ET window"
  sleep "$SLEEP"
done
