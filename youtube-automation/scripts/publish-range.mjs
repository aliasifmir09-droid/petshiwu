#!/usr/bin/env node
/**
 * REMOVED: multi-day YouTube publishAt scheduling.
 * Use live every-2-hour publishing instead (petshiwu-loop / publish-petshiwu-live).
 */
console.error(
  'REFUSED: publish-range (YouTube schedule/publishAt) is disabled.\n' +
    'Use: node scripts/publish-petshiwu-live.mjs --privacy public\n' +
    'Or:  bash scripts/restart-all-loops.sh'
);
process.exit(2);
