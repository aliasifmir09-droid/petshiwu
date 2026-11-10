#!/usr/bin/env node
/**
 * Render today's topic (bananas-15s style) and upload/schedule it.
 *
 * Usage:
 *   node scripts/publish-daily.mjs --date 2026-11-10 --privacy private
 *   node scripts/publish-daily.mjs --topic dog-eats-grass --privacy private
 *   node scripts/publish-daily.mjs --date 2026-11-11 --privacy private --schedule "2026-11-11T18:00:00-05:00"
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

const date = arg('date', new Date().toISOString().slice(0, 10));
const topic = arg('topic');
const privacy = arg('privacy', 'private');
const schedule = arg('schedule');
const python = arg('python', '/tmp/ytvenv/bin/python');

const renderArgs = [resolve(root, 'scripts/render_bananas_style.py'), '--date', date];
if (topic) {
  renderArgs.push('--topic', topic);
}

console.log('Rendering…');
const renderOut = execFileSync(python, renderArgs, { encoding: 'utf8', cwd: root });
const lines = renderOut.trim().split('\n');
// last JSON object
let meta;
for (let i = lines.length - 1; i >= 0; i--) {
  if (lines[i].trim().startsWith('{')) {
    meta = JSON.parse(lines.slice(i).join('\n'));
    break;
  }
}
if (!meta?.file || !existsSync(meta.file)) {
  console.error('Render failed to produce file', renderOut);
  process.exit(1);
}

const uploadArgs = [
  resolve(root, 'scripts/upload.mjs'),
  '--file',
  meta.file,
  '--title',
  meta.youtubeTitle,
  '--description',
  meta.description,
  '--privacy',
  schedule ? 'private' : privacy,
  '--tags',
  meta.tags,
];
if (schedule) uploadArgs.push('--schedule', schedule);

console.log('Uploading…');
const uploaded = execFileSync(process.execPath, uploadArgs, {
  encoding: 'utf8',
  cwd: root,
  env: process.env,
});
console.log(uploaded);
const result = {
  date,
  topic: meta.id,
  privacy: schedule ? 'scheduled-private' : privacy,
  schedule: schedule || null,
  upload: JSON.parse(uploaded),
};
console.log(JSON.stringify(result, null, 2));
