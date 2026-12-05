#!/usr/bin/env node
/** Delete videos by id. Usage: node scripts/delete-videos.mjs --env .env --ids-file /tmp/ids.txt */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import dotenv from 'dotenv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}
dotenv.config({ path: resolve(arg('env', resolve(root, '.env'))) });
let ids = (arg('ids', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const idsFile = arg('ids-file');
if (idsFile) ids = readFileSync(resolve(idsFile), 'utf8').split(/\s+/).filter(Boolean);
if (!ids.length) {
  console.error('Need --ids or --ids-file');
  process.exit(1);
}
const oauth2 = new google.auth.OAuth2(process.env.YOUTUBE_CLIENT_ID, process.env.YOUTUBE_CLIENT_SECRET);
oauth2.setCredentials({ refresh_token: process.env.YOUTUBE_REFRESH_TOKEN });
const youtube = google.youtube({ version: 'v3', auth: oauth2 });
let ok = 0, fail = 0;
for (const id of ids) {
  try {
    await youtube.videos.delete({ id });
    console.log(JSON.stringify({ id, deleted: true }));
    ok++;
  } catch (e) {
    console.error(JSON.stringify({ id, deleted: false, error: String(e.message || e).slice(0, 200) }));
    fail++;
  }
}
console.log(JSON.stringify({ ok, fail, total: ids.length }));
process.exit(fail ? 1 : 0);
