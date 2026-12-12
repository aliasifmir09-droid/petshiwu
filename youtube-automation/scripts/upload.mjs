#!/usr/bin/env node
/**
 * Upload a Short/video LIVE (public/unlisted/private). No YouTube publishAt schedule.
 *
 * Usage:
 *   node scripts/upload.mjs \
 *     --file ./out/short.mp4 \
 *     --title "Can dogs eat green beans?" \
 *     --description "..." \
 *     --privacy public
 *
 * privacy: private | unlisted | public
 */
import { createReadStream, existsSync } from 'node:fs';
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

const envFile = arg('env', resolve(root, '.env'));
dotenv.config({ path: resolve(envFile) });

const file = arg('file');
const title = arg('title');
const description = arg('description', '');
const privacy = arg('privacy', 'private');
const tags = (arg('tags', 'pets,petshiwu,petcare') || '').split(',').map((t) => t.trim()).filter(Boolean);

if (process.argv.includes('--schedule') || arg('schedule')) {
  console.error('REFUSED: YouTube publishAt scheduling is disabled. Use live upload (no --schedule).');
  process.exit(2);
}

if (!file || !title) {
  console.error('Required: --file and --title');
  process.exit(1);
}
const abs = resolve(file);
if (!existsSync(abs)) {
  console.error('File not found:', abs);
  process.exit(1);
}

const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) {
  console.error('Missing OAuth env vars. Run npm run auth first.');
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET);
oauth2.setCredentials({ refresh_token: YOUTUBE_REFRESH_TOKEN });
const youtube = google.youtube({ version: 'v3', auth: oauth2 });

const res = await youtube.videos.insert({
  part: ['snippet', 'status'],
  requestBody: {
    snippet: {
      title,
      description,
      tags,
      categoryId: '15', // Pets & Animals
    },
    status: {
      privacyStatus: privacy,
    },
  },
  media: {
    body: createReadStream(abs),
  },
});

console.log(JSON.stringify({
  videoId: res.data.id,
  url: `https://youtu.be/${res.data.id}`,
  title: res.data.snippet?.title,
  privacy: res.data.status?.privacyStatus,
  publishAt: null,
}, null, 2));
