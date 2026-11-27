#!/usr/bin/env bash
# Sleep until a wall-clock deadline (unix epoch seconds).
# Wakes every CHUNK seconds so a paused/resumed cloud VM can catch up.
#
# Usage: bash scripts/wait-wallclock.sh <deadline_epoch> [label] [chunk_sec]
# NOTE: do not rewrite this file while a wait is running (bash re-reads source).
set -u
DEADLINE="${1:?deadline epoch required}"
LABEL="${2:-wait}"
CHUNK="${3:-30}"
LOG_HINT="${LOG:-}"

while true; do
  NOW=$(date +%s)
  LEFT=$(( DEADLINE - NOW ))
  if [ "$LEFT" -le 0 ]; then
    break
  fi
  SLEEP_FOR=$CHUNK
  if [ "$LEFT" -lt "$CHUNK" ]; then
    SLEEP_FOR=$LEFT
  fi
  # Best-effort status; never block the wait on log I/O.
  if [ -n "$LOG_HINT" ] && { [ "$LEFT" -le "$CHUNK" ] || [ $(( LEFT % 300 )) -lt "$CHUNK" ]; }; then
    ( echo "$LABEL — ${LEFT}s left $(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$LOG_HINT" ) 2>/dev/null &
  fi
  sleep "$SLEEP_FOR"
done
exit 0
