#!/usr/bin/env node
/**
 * REMOVED: YouTube publishAt day-slot scheduling does not work reliably for us.
 * Use live every-2-hour publishing instead:
 *   node scripts/publish-petshiwu-live.mjs --privacy public
 *   bash scripts/petshiwu-loop.sh
 */
console.error(
  'REFUSED: publish-daily (YouTube schedule/publishAt) is disabled.\n' +
    'Use: node scripts/publish-petshiwu-live.mjs --privacy public\n' +
    'Or:  bash scripts/petshiwu-loop.sh  (fresh Short every 2 hours)'
);
process.exit(2);
