#!/usr/bin/env bash
# Restart Petshiwu + Blue Brief + LinkedIn with the agreed patterns.
# Requires .env / .env.bluebrief / .env.linkedin already written.
set -euo pipefail
cd "$(dirname "$0")/.."
TMUX="tmux -f /exec-daemon/tmux.portal.conf"
PYTHON="${PYTHON:-/tmp/ytvenv/bin/python}"
export PYTHON

need() { [[ -f "$1" ]] || { echo "MISSING $1"; exit 1; }; }
need .env
need .env.bluebrief
need .env.linkedin
need "$PYTHON"

echo "whoami petshiwu:"
node scripts/whoami.mjs --env .env | head -20
echo "whoami bluebrief:"
node scripts/whoami.mjs --env .env.bluebrief | head -20

# Kill old schedule/30min sessions too — live 2h only.
for s in petshiwu-2h bluebrief-2h bluebrief-30min linkedin-2h petshiwu-sched bluebrief-sched; do
  $TMUX kill-session -t "$s" 2>/dev/null || true
done

# Petshiwu: every 2h, music-only Shorts (posts immediately on restart)
$TMUX new-session -d -s petshiwu-2h -c "$PWD" -- bash -lc \
  "PYTHON=$PYTHON bash scripts/petshiwu-loop.sh 2>&1 | tee -a /opt/cursor/artifacts/petshiwu-loop.log"

# Blue Brief: latest news every 2h, music-only (SKIP_ALIGN posts now after long pause)
$TMUX new-session -d -s bluebrief-2h -c "$PWD" -- bash -lc \
  "SKIP_ALIGN=1 bash scripts/bluebrief-loop.sh 2>&1 | tee -a /opt/cursor/artifacts/bluebrief-loop.log"

# LinkedIn: 3 text (word) posts only, 2h stagger between posts
$TMUX new-session -d -s linkedin-2h -c "$PWD" -- bash -lc \
  "VIDEOS=0 TEXTS=3 STAGGER_MIN=120 bash scripts/linkedin-loop.sh 2>&1 | tee -a /opt/cursor/artifacts/linkedin-loop.log"

sleep 2
$TMUX ls
echo "RESTARTED $(date -u +%Y-%m-%dT%H:%M:%SZ)"
