#!/usr/bin/env node
/**
 * Petshiwu live publisher — music only, NO schedule/publishAt.
 * Renders next unused topic and uploads PUBLIC immediately.
 *
 *   node scripts/publish-petshiwu-live.mjs --privacy public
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

const privacy = arg('privacy', 'public');
const python = arg('python', '/tmp/ytvenv/bin/python');
const envFile = arg('env', resolve(root, '.env'));
const count = Number(arg('count', '1'));

const topics = JSON.parse(readFileSync(resolve(root, 'content/topics.json'), 'utf8'));
const postedPath = resolve(root, 'content/petshiwu-posted.json');
const posted = existsSync(postedPath) ? JSON.parse(readFileSync(postedPath, 'utf8')) : { ids: [] };
const postedIds = new Set(posted.ids || []);

const queue = topics.filter((t) => !postedIds.has(t.id));
if (!queue.length) {
  console.error('No unused Petshiwu topics left — regenerate topic bank');
  process.exit(1);
}

mkdirSync(resolve(root, 'out'), { recursive: true });
const results = [];

for (const topic of queue.slice(0, count)) {
  console.log(`\n=== LIVE MUSIC-ONLY ${topic.id} | ${topic.youtubeTitle} ===`);
  let meta;
  try {
    const renderOut = execFileSync(
      python,
      [resolve(root, 'scripts/render_bananas_style.py'), '--topic', topic.id],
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

  try {
    const uploadedRaw = execFileSync(
      process.execPath,
      [
        resolve(root, 'scripts/upload.mjs'),
        '--env', envFile,
        '--file', meta.file,
        '--title', meta.youtubeTitle,
        '--description', meta.description,
        '--privacy', privacy,
        '--tags', meta.tags,
        // NO --schedule
      ],
      { encoding: 'utf8', cwd: root, env: process.env }
    );
    const utrim = uploadedRaw.trim();
    const uploaded = JSON.parse(utrim.slice(utrim.lastIndexOf('{')));
    postedIds.add(topic.id);
    results.push({ id: topic.id, ok: true, uploaded, title: topic.youtubeTitle, audio: 'music-only' });
    console.log(JSON.stringify(uploaded));
  } catch (e) {
    const err = String(e?.stderr || e.message || e);
    const quota = /uploadLimitExceeded|exceeded the number of videos/i.test(err);
    results.push({ id: topic.id, ok: false, stage: 'upload', quota, error: err.slice(0, 400) });
    console.error('UPLOAD FAIL', topic.id, quota ? 'QUOTA' : err.slice(0, 200));
    if (quota) break;
  }
}

writeFileSync(
  postedPath,
  JSON.stringify({ ids: [...postedIds], updatedAt: new Date().toISOString() }, null, 2)
);
const summaryPath = resolve(root, 'out', `pet-live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(summaryPath, JSON.stringify({ results }, null, 2));
console.log('\nSUMMARY', summaryPath);
console.log(JSON.stringify({
  ok: results.filter((r) => r.ok).length,
  fail: results.filter((r) => !r.ok).length,
  results,
}, null, 2));
process.exit(results.some((r) => r.ok) ? 0 : 1);
