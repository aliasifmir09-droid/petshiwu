#!/usr/bin/env bash
# Retry Blue Brief live upload until YouTube quota allows it.
# Always prefers FRESH latest news — never keep retrying a stale pending story.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-retry.log
META=out/bluebrief/pending/next-live.json
MAX_PENDING_AGE_SEC=7200  # 2h — after that, drop and fetch latest
echo "retry start $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"

drop_stale_pending() {
  if [ ! -f "$META" ]; then return 0; fi
  local age
  age=$(( $(date +%s) - $(stat -c %Y "$META") ))
  if [ "$age" -gt "$MAX_PENDING_AGE_SEC" ]; then
    echo "dropping stale pending (${age}s old) — will fetch latest" | tee -a "$LOG"
    rm -f "$META" out/bluebrief/pending/next-live.mp4
  fi
}

for i in $(seq 1 48); do
  drop_stale_pending
  if [ ! -f "$META" ]; then
    echo "attempt $i — fetching+publishing FRESH live" | tee -a "$LOG"
    if node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --stagger-min 0 --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1; then
      echo "LIVE UPLOAD OK $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
      exit 0
    fi
    # publish script already logged quota/fail — back off
    if rg -q 'uploadLimitExceeded|QUOTA|exceeded the number of videos' "$LOG"; then
      echo "quota still hit — sleep 20m" | tee -a "$LOG"
      sleep 1200
    else
      echo "publish failed — sleep 10m" | tee -a "$LOG"
      sleep 600
    fi
  else
    TITLE=$(python3 -c "import json;print(json.load(open('$META'))['youtubeTitle'])")
    DESC=$(python3 -c "import json;print(json.load(open('$META'))['description'])")
    FILE=$(python3 -c "import json;print(json.load(open('$META'))['file'])")
    TAGS=$(python3 -c "import json;print(json.load(open('$META'))['tags'])")
    echo "attempt $i upload pending: $TITLE" | tee -a "$LOG"
    if OUT=$(node scripts/upload.mjs --env .env.bluebrief --file "$FILE" --title "$TITLE" --description "$DESC" --privacy public --tags "$TAGS" 2>&1); then
      echo "$OUT" | tee -a "$LOG"
      echo "LIVE UPLOAD OK $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
      SID=$(python3 -c "import json;print(json.load(open('$META')).get('storyId') or '')")
      /tmp/ytvenv/bin/python scripts/fetch_latest_news.py --mark-posted "$SID" >/dev/null 2>&1 || true
      rm -f "$META" out/bluebrief/pending/next-live.mp4
      exit 0
    else
      echo "$OUT" | tail -8 | tee -a "$LOG"
      if echo "$OUT" | rg -q 'uploadLimitExceeded|exceeded the number of videos'; then
        echo "quota still hit — sleep 20m" | tee -a "$LOG"
        sleep 1200
      else
        echo "other error — drop pending, refetch latest in 10m" | tee -a "$LOG"
        rm -f "$META" out/bluebrief/pending/next-live.mp4
        sleep 600
      fi
    fi
  fi
done
echo "retry gave up $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
exit 1
