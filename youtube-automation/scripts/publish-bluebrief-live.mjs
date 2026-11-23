#!/usr/bin/env node
/**
 * The Blue Brief — LIVE latest/hot news every run.
 * Default: fetch hottest unused headline, render (music only), upload PUBLIC now.
 *
 * Cron / loop usage (every 2 hours):
 *   node scripts/publish-bluebrief-live.mjs --count 1 --privacy public
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

const count = Number(arg('count', '1'));
const privacy = arg('privacy', 'public');
const python = arg('python', '/tmp/ytvenv/bin/python');
const envFile = arg('env', resolve(root, '.env.bluebrief'));
// For live cadence we do NOT schedule old topics — every item in this run goes NOW
// unless --stagger-min > 0 is explicitly passed.
const staggerMin = Number(arg('stagger-min', '0'));
const fetchLimit = Number(arg('fetch-limit', String(Math.max(25, count * 3))));

mkdirSync(resolve(root, 'out', 'bluebrief'), { recursive: true });

const fetchOut = execFileSync(
  python,
  [resolve(root, 'scripts/fetch_latest_news.py'), '--limit', String(fetchLimit)],
  { encoding: 'utf8', cwd: root }
);
console.log(fetchOut.trim().slice(-800));

const latest = JSON.parse(readFileSync(resolve(root, 'content/bluebrief-latest.json'), 'utf8'));
const topics = (latest.topics || []).slice(0, count);
if (!topics.length) {
  console.error('No fresh hot headlines available');
  process.exit(1);
}

const postedPath = resolve(root, 'content/bluebrief-posted.json');
const posted = existsSync(postedPath) ? JSON.parse(readFileSync(postedPath, 'utf8')) : { ids: [] };
const postedIds = new Set(posted.ids || []);

const results = [];
const now = Date.now();

for (let i = 0; i < topics.length; i++) {
  const topic = topics[i];
  const scheduleAt =
    staggerMin > 0 && i > 0
      ? new Date(now + i * staggerMin * 60 * 1000).toISOString()
      : null;
  console.log(`\n=== LIVE ${topic.id} | score=${topic.hotScore ?? '?'} | ${scheduleAt || 'NOW'} | ${topic.youtubeTitle} ===`);

  let meta;
  try {
    const renderOut = execFileSync(
      python,
      [resolve(root, 'scripts/render_bluebrief_style.py'), '--topic', topic.id],
      { encoding: 'utf8', cwd: root }
    );
    const trimmed = renderOut.trim();
    meta = JSON.parse(trimmed.slice(trimmed.lastIndexOf('{')));
  } catch (e) {
    results.push({ id: topic.id, ok: false, stage: 'render', error: String(e.message || e) });
    continue;
  }

  if (!meta?.file || !existsSync(meta.file)) {
    results.push({ id: topic.id, ok: false, stage: 'render', error: 'missing file' });
    continue;
  }
  if (Number(meta.durationSec || 0) > 40.05) {
    results.push({ id: topic.id, ok: false, stage: 'duration', error: `too long: ${meta.durationSec}s` });
    console.error('SKIP too long', topic.id, meta.durationSec);
    continue;
  }

  const uploadArgs = [
    resolve(root, 'scripts/upload.mjs'),
    '--env', envFile,
    '--file', meta.file,
    '--title', meta.youtubeTitle,
    '--description', meta.description,
    '--privacy', scheduleAt ? 'private' : privacy,
    '--tags', meta.tags,
  ];
  if (scheduleAt) uploadArgs.push('--schedule', scheduleAt);

  try {
    const uploadedRaw = execFileSync(process.execPath, uploadArgs, {
      encoding: 'utf8',
      cwd: root,
      env: process.env,
    });
    const utrim = uploadedRaw.trim();
    const uploaded = JSON.parse(utrim.slice(utrim.lastIndexOf('{')));
    if (topic.storyId) postedIds.add(topic.storyId);
    results.push({
      id: topic.id,
      ok: true,
      hotScore: topic.hotScore,
      schedule: scheduleAt,
      uploaded,
      title: topic.youtubeTitle,
    });
    console.log(JSON.stringify(uploaded));
  } catch (e) {
    const err = String(e?.stderr || e.message || e);
    const quota = /uploadLimitExceeded|exceeded the number of videos/i.test(err);
    results.push({ id: topic.id, ok: false, stage: 'upload', quota, error: err.slice(0, 500) });
    console.error('UPLOAD FAIL', topic.id, quota ? 'QUOTA' : err.slice(0, 200));
    if (quota) {
      // stop burning attempts this run
      break;
    }
  }
}

writeFileSync(
  postedPath,
  JSON.stringify({ ids: [...postedIds], updatedAt: new Date().toISOString() }, null, 2)
);

const summaryPath = resolve(
  root,
  'out',
  'bluebrief',
  `live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
);
writeFileSync(summaryPath, JSON.stringify({ count: results.length, results }, null, 2));
console.log('\nSUMMARY', summaryPath);
console.log(
  JSON.stringify(
    {
      ok: results.filter((r) => r.ok).length,
      fail: results.filter((r) => !r.ok).length,
      quota: results.some((r) => r.quota),
      results,
    },
    null,
    2
  )
);

const hardFail = results.length === 0 || results.every((r) => !r.ok);
process.exit(hardFail ? 1 : 0);
