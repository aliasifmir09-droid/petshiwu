#!/usr/bin/env node
/**
 * The Blue Brief — latest-news publisher.
 * Fetches fresh headlines, renders navy-style Shorts with VO+music,
 * uploads the first immediately, schedules the rest every 30 minutes.
 *
 * Usage:
 *   node scripts/publish-bluebrief-live.mjs --count 8 --privacy public
 *   node scripts/publish-bluebrief-live.mjs --count 1   # cron: one fresh now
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
const intervalMin = Number(arg('interval-min', '30'));
const fetchLimit = Number(arg('fetch-limit', String(Math.max(20, count * 2))));

mkdirSync(resolve(root, 'out', 'bluebrief'), { recursive: true });

execFileSync(python, [resolve(root, 'scripts/fetch_latest_news.py'), '--limit', String(fetchLimit)], {
  encoding: 'utf8',
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
});

const latest = JSON.parse(readFileSync(resolve(root, 'content/bluebrief-latest.json'), 'utf8'));
const topics = (latest.topics || []).slice(0, count);
if (!topics.length) {
  console.error('No fresh headlines available');
  process.exit(1);
}

const postedPath = resolve(root, 'content/bluebrief-posted.json');
const posted = existsSync(postedPath) ? JSON.parse(readFileSync(postedPath, 'utf8')) : { ids: [] };
const postedIds = new Set(posted.ids || []);

const results = [];
const now = Date.now();

for (let i = 0; i < topics.length; i++) {
  const topic = topics[i];
  const scheduleAt = i === 0 ? null : new Date(now + i * intervalMin * 60 * 1000).toISOString();
  console.log(`\n=== ${topic.id} | ${scheduleAt || 'NOW'} | ${topic.youtubeTitle} ===`);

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
    results.push({ id: topic.id, ok: true, schedule: scheduleAt, uploaded, title: topic.youtubeTitle });
    console.log(JSON.stringify(uploaded));
  } catch (e) {
    results.push({ id: topic.id, ok: false, stage: 'upload', error: String(e?.stderr || e.message || e) });
    console.error('UPLOAD FAIL', topic.id, e.message);
  }
}

writeFileSync(postedPath, JSON.stringify({
  ids: [...postedIds],
  updatedAt: new Date().toISOString(),
}, null, 2));

const summaryPath = resolve(root, 'out', 'bluebrief', `live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(summaryPath, JSON.stringify({ count: results.length, results }, null, 2));
console.log('\nSUMMARY', summaryPath);
console.log(JSON.stringify({
  ok: results.filter((r) => r.ok).length,
  fail: results.filter((r) => !r.ok).length,
  results,
}, null, 2));
process.exit(results.some((r) => r.ok) ? 0 : 1);
