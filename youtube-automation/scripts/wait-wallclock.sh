#!/usr/bin/env bash
# Sleep until a wall-clock deadline (unix epoch seconds).
# Wakes every CHUNK seconds so a paused/resumed cloud VM can catch up
# instead of staying stuck inside a long `sleep N` that froze with the guest.
#
# Usage: bash scripts/wait-wallclock.sh <deadline_epoch> [label] [chunk_sec]
set -u
DEADLINE="${1:?deadline epoch required}"
LABEL="${2:-wait}"
CHUNK="${3:-30}"
LOG_HINT="${LOG:-}"
# Never let log I/O block the wait loop (EAGAIN / full disk / busy file).
log_line() {
  if [ -z "$LOG_HINT" ]; then return 0; fi
  # timeout + ignore failures — keepalive must not hang on tee/log
  timeout 2s bash -c "echo \"\$1\" >>\"\$2\"" _ "$1" "$LOG_HINT" 2>/dev/null || true
}

while true; do
  NOW=$(date +%s)
  LEFT=$(( DEADLINE - NOW ))
  if [ "$LEFT" -le 0 ]; then
    log_line "$LABEL — done (deadline passed) $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    break
  fi
  SLEEP_FOR=$CHUNK
  if [ "$LEFT" -lt "$CHUNK" ]; then
    SLEEP_FOR=$LEFT
  fi
  # Only log ~every 5 minutes to cut I/O pressure
  if [ $(( LEFT % 300 )) -lt "$CHUNK" ] || [ "$LEFT" -le "$CHUNK" ]; then
    log_line "$LABEL — ${LEFT}s left (chunk ${SLEEP_FOR}s) $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  fi
  sleep "$SLEEP_FOR" || true
done
exit 0
