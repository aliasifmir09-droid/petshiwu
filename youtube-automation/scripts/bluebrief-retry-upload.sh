#!/usr/bin/env bash
# Retry pending Blue Brief live upload until YouTube quota allows it.
set -u
cd /agent/repos/petshiwu/youtube-automation
LOG=/opt/cursor/artifacts/bluebrief-retry.log
META=out/bluebrief/pending/next-live.json
echo "retry start $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
for i in $(seq 1 48); do
  if [ ! -f "$META" ]; then
    echo "no pending meta — fetching+publishing fresh live" | tee -a "$LOG"
    if node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --stagger-min 0 --python /tmp/ytvenv/bin/python --env .env.bluebrief >>"$LOG" 2>&1; then
      echo "LIVE UPLOAD OK $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
      exit 0
    fi
  else
    TITLE=$(python3 -c "import json;print(json.load(open('$META'))['youtubeTitle'])")
    DESC=$(python3 -c "import json;print(json.load(open('$META'))['description'])")
    FILE=$(python3 -c "import json;print(json.load(open('$META'))['file'])")
    TAGS=$(python3 -c "import json;print(json.load(open('$META'))['tags'])")
    echo "attempt $i upload: $TITLE" | tee -a "$LOG"
    if OUT=$(node scripts/upload.mjs --env .env.bluebrief --file "$FILE" --title "$TITLE" --description "$DESC" --privacy public --tags "$TAGS" 2>&1); then
      echo "$OUT" | tee -a "$LOG"
      echo "LIVE UPLOAD OK $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
      # mark posted + start normal 30m loop
      SID=$(python3 -c "import json;print(json.load(open('$META')).get('storyId') or '')")
      /tmp/ytvenv/bin/python scripts/fetch_latest_news.py --mark-posted "$SID" >/dev/null 2>&1 || true
      rm -f "$META"
      exit 0
    else
      echo "$OUT" | tail -5 | tee -a "$LOG"
      if echo "$OUT" | rg -q 'uploadLimitExceeded|exceeded the number of videos'; then
        echo "quota still hit — sleep 20m" | tee -a "$LOG"
        sleep 1200
      else
        echo "other error — sleep 10m" | tee -a "$LOG"
        sleep 600
      fi
    fi
  fi
done
echo "retry gave up $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG"
exit 1
