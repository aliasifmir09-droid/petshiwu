#!/usr/bin/env node
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import dotenv from 'dotenv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? true;
}
const envFile = arg('env', resolve(root, '.env'));
dotenv.config({ path: resolve(envFile), override: true });

const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) {
  console.error('Missing YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REFRESH_TOKEN in', envFile);
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET);
oauth2.setCredentials({ refresh_token: YOUTUBE_REFRESH_TOKEN });
const youtube = google.youtube({ version: 'v3', auth: oauth2 });
const me = await youtube.channels.list({ part: ['snippet', 'statistics', 'contentDetails'], mine: true });
const ch = me.data.items?.[0];
if (!ch) {
  console.error('No channel returned for this token. Re-auth with the channel owner account.');
  process.exit(1);
}
console.log(JSON.stringify({
  env: envFile,
  title: ch.snippet?.title,
  customUrl: ch.snippet?.customUrl,
  channelId: ch.id,
  subscribers: ch.statistics?.subscriberCount,
  videos: ch.statistics?.videoCount,
  views: ch.statistics?.viewCount,
}, null, 2));
