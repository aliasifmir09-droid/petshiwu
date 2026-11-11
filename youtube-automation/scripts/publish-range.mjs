#!/usr/bin/env node
/**
 * Publish/schedule Shorts for a date range (inclusive).
 * Future days: all slots use YouTube publishAt.
 *
 * Usage:
 *   node scripts/publish-range.mjs --from 2026-11-11 --to 2026-11-17 --privacy public
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

function eachDate(from, to) {
  const out = [];
  const cur = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (cur <= end) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

const from = arg('from');
const to = arg('to');
const privacy = arg('privacy', 'public');
const python = arg('python', '/tmp/ytvenv/bin/python');

if (!from || !to) {
  console.error('Required: --from YYYY-MM-DD --to YYYY-MM-DD');
  process.exit(1);
}

const dates = eachDate(from, to);
mkdirSync(resolve(root, 'out'), { recursive: true });
const summary = { from, to, days: [], startedAt: new Date().toISOString() };

for (const date of dates) {
  console.log(`\n######## DAY ${date} ########`);
  try {
    const raw = execFileSync(
      process.execPath,
      [
        resolve(root, 'scripts/publish-daily.mjs'),
        '--date', date,
        '--privacy', privacy,
        '--python', python,
      ],
      { encoding: 'utf8', cwd: root, env: process.env, maxBuffer: 20 * 1024 * 1024 }
    );
    console.log(raw);
    const dailyPath = resolve(root, 'out', `daily-${date}.json`);
    const daily = existsSync(dailyPath) ? JSON.parse(readFileSync(dailyPath, 'utf8')) : null;
    summary.days.push({ date, ok: true, daily });
  } catch (e) {
    console.error(`DAY FAIL ${date}`, e.message);
    const dailyPath = resolve(root, 'out', `daily-${date}.json`);
    const daily = existsSync(dailyPath) ? JSON.parse(readFileSync(dailyPath, 'utf8')) : null;
    summary.days.push({ date, ok: false, error: String(e.message || e), daily });
  }
}

summary.finishedAt = new Date().toISOString();
summary.okDays = summary.days.filter((d) => d.ok).length;
summary.failDays = summary.days.filter((d) => !d.ok).length;
summary.okVideos = summary.days.reduce((n, d) => n + (d.daily?.results?.filter((r) => r.ok).length || 0), 0);
summary.failVideos = summary.days.reduce((n, d) => n + (d.daily?.results?.filter((r) => !r.ok).length || 0), 0);

const outPath = resolve(root, 'out', `range-${from}_to_${to}.json`);
writeFileSync(outPath, JSON.stringify(summary, null, 2));
console.log('\nRANGE SUMMARY', outPath);
console.log(JSON.stringify({
  from, to,
  okDays: summary.okDays,
  failDays: summary.failDays,
  okVideos: summary.okVideos,
  failVideos: summary.failVideos,
}, null, 2));
process.exit(summary.failVideos === 0 && summary.failDays === 0 ? 0 : 1);
