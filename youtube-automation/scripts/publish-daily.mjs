#!/usr/bin/env node
/**
 * Publish 7 Shorts for a calendar day.
 * Schedule: 8am, 10am, 12pm, 2pm, 4pm, 6pm, 8pm America/New_York.
 *
 * Past slots publish immediately (public).
 * Future slots upload private with publishAt.
 *
 * Usage:
 *   node scripts/publish-daily.mjs --date 2026-11-10 --privacy public
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SLOTS = [8, 10, 12, 14, 16, 18, 20];

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

function etParts(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** Convert America/New_York wall clock to ISO UTC for YouTube publishAt. */
function scheduleIso(dateStr, hourEt) {
  const noonUtc = new Date(`${dateStr}T17:00:00Z`);
  const tz = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'shortOffset',
    hour: '2-digit',
  }).formatToParts(noonUtc);
  const off = tz.find((p) => p.type === 'timeZoneName')?.value || 'GMT-5';
  const m = off.match(/GMT([+-]\d+)/);
  const hoursOff = m ? Number(m[1]) : -5;
  const sign = hoursOff <= 0 ? '-' : '+';
  const abs = Math.abs(hoursOff);
  const isoLocal = `${dateStr}T${String(hourEt).padStart(2, '0')}:00:00${sign}${String(abs).padStart(2, '0')}:00`;
  return new Date(isoLocal).toISOString();
}

const date = arg('date', etParts().date);
const privacyDefault = arg('privacy', 'public');
const python = arg('python', '/tmp/ytvenv/bin/python');
const limit = Number(arg('limit', '7'));

const topics = JSON.parse(readFileSync(resolve(root, 'content/topics.json'), 'utf8'))
  .filter((t) => t.date === date)
  .sort((a, b) => a.slot - b.slot)
  .slice(0, limit);

if (!topics.length) {
  console.error(`No topics for ${date}`);
  process.exit(1);
}

const nowEt = etParts();
const results = [];
mkdirSync(resolve(root, 'out'), { recursive: true });

for (const topic of topics) {
  const hour = topic.hourEt ?? SLOTS[topic.slot] ?? 8;
  const isToday = date === nowEt.date;
  const isFutureDay = date > nowEt.date;
  // Schedule only future wall-clock slots; past/current hour on today (or past days) go live now.
  const shouldSchedule = isFutureDay || (isToday && hour > nowEt.hour);
  const schedule = shouldSchedule ? scheduleIso(date, hour) : null;

  console.log(`\n=== ${topic.id} slot=${topic.slot} hourEt=${hour} schedule=${schedule || 'NOW'} ===`);
  const renderOut = execFileSync(
    python,
    [resolve(root, 'scripts/render_bananas_style.py'), '--topic', topic.id],
    { encoding: 'utf8', cwd: root }
  );
  const trimmed = renderOut.trim();
  const meta = JSON.parse(trimmed.slice(trimmed.lastIndexOf('{')));
  if (!meta?.file || !existsSync(meta.file)) {
    results.push({ id: topic.id, ok: false, error: 'render failed', renderOut: trimmed.slice(-500) });
    continue;
  }

  const uploadArgs = [
    resolve(root, 'scripts/upload.mjs'),
    '--file', meta.file,
    '--title', meta.youtubeTitle,
    '--description', meta.description,
    '--privacy', schedule ? 'private' : privacyDefault,
    '--tags', meta.tags,
  ];
  if (schedule) uploadArgs.push('--schedule', schedule);

  try {
    const uploadedRaw = execFileSync(process.execPath, uploadArgs, {
      encoding: 'utf8',
      cwd: root,
      env: process.env,
    });
    const utrim = uploadedRaw.trim();
    const uploaded = JSON.parse(utrim.slice(utrim.lastIndexOf('{')));
    results.push({ id: topic.id, ok: true, hourEt: hour, schedule, uploaded });
    console.log(JSON.stringify(uploaded));
  } catch (e) {
    results.push({ id: topic.id, ok: false, error: String(e?.stderr || e.message || e) });
    console.error('UPLOAD FAIL', topic.id, e.message);
  }
}

const summaryPath = resolve(root, 'out', `daily-${date}.json`);
writeFileSync(summaryPath, JSON.stringify({ date, count: results.length, results }, null, 2));
console.log('\nSUMMARY', summaryPath);
console.log(JSON.stringify({
  date,
  ok: results.filter((r) => r.ok).length,
  fail: results.filter((r) => !r.ok).length,
  results,
}, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
