#!/usr/bin/env node
/**
 * One-time YouTube OAuth for @petshiwuinc.
 *
 * Flow:
 * 1. Prints a Google consent URL
 * 2. You open it, sign in as the channel owner, Allow
 * 3. Browser redirects to http://127.0.0.1:53682/?code=...
 * 4. Copy the FULL redirect URL (or just the code= value) and paste here
 * 5. Script writes YOUTUBE_REFRESH_TOKEN into .env
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import dotenv from 'dotenv';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
dotenv.config({ path: resolve(root, '.env') });

const CLIENT_ID = process.env.YOUTUBE_CLIENT_ID;
const CLIENT_SECRET = process.env.YOUTUBE_CLIENT_SECRET;
const REDIRECT_PORT = Number(process.env.YOUTUBE_OAUTH_PORT || 53682);
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/`;

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/youtube.force-ssl',
];

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(`
Missing YOUTUBE_CLIENT_ID or YOUTUBE_CLIENT_SECRET.

1) Create a Desktop OAuth client in Google Cloud (YouTube Data API v3 enabled)
2) Put values in youtube-automation/.env  (copy from .env.example)
3) Re-run: npm run auth
`);
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

const authUrl = oauth2.generateAuthUrl({
  access_type: 'offline',
  prompt: 'consent',
  scope: SCOPES,
});

console.log(`
========================================
Petshiwu YouTube auth
========================================

1. Open this URL in YOUR browser (channel owner Google account):

${authUrl}

2. Choose the Google account that owns @petshiwuinc
3. Click Allow
4. You will land on a page that may say "can't connect" — that is OK.
5. Copy the FULL address bar URL (starts with http://127.0.0.1:${REDIRECT_PORT}/?code=...)
   and paste it below, then press Enter.

Waiting for redirect on ${REDIRECT_URI}
(or paste the URL / code manually)
`);

function extractCode(input) {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.includes('code=')) {
      const u = new URL(trimmed);
      return u.searchParams.get('code');
    }
  } catch {
    // not a URL — treat as raw code
  }
  return trimmed;
}

function upsertEnv(key, value) {
  const envPath = resolve(root, '.env');
  let text = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  const line = `${key}=${value}`;
  if (new RegExp(`^${key}=`, 'm').test(text)) {
    text = text.replace(new RegExp(`^${key}=.*$`, 'm'), line);
  } else {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `${line}\n`;
  }
  writeFileSync(envPath, text, 'utf8');
}

async function exchange(code) {
  const { tokens } = await oauth2.getToken(code);
  if (!tokens.refresh_token) {
    console.error(
      'No refresh_token returned. Revoke prior access at https://myaccount.google.com/permissions then re-run with prompt=consent.'
    );
    process.exit(1);
  }
  upsertEnv('YOUTUBE_REFRESH_TOKEN', tokens.refresh_token);
  oauth2.setCredentials(tokens);
  const youtube = google.youtube({ version: 'v3', auth: oauth2 });
  const me = await youtube.channels.list({ part: ['snippet', 'statistics'], mine: true });
  const ch = me.data.items?.[0];
  console.log(`
✅ Auth OK
Channel: ${ch?.snippet?.title || '(unknown)'}
Handle/custom: ${ch?.snippet?.customUrl || '(none)'}
Subscribers: ${ch?.statistics?.subscriberCount || '?'}
Videos: ${ch?.statistics?.videoCount || '?'}

Refresh token saved to youtube-automation/.env as YOUTUBE_REFRESH_TOKEN
Also add YOUTUBE_REFRESH_TOKEN to Cursor Environment Secrets for future agents.
`);
}

// Prefer automatic capture if loopback is reachable from the same machine.
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', REDIRECT_URI);
    const code = u.searchParams.get('code');
    const err = u.searchParams.get('error');
    if (err) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end(`OAuth error: ${err}`);
      console.error('OAuth error:', err);
      process.exit(1);
    }
    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing code');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<h1>Petshiwu YouTube connected</h1><p>You can close this tab.</p>');
    server.close();
    await exchange(code);
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
});

server.listen(REDIRECT_PORT, '127.0.0.1');

// Manual paste fallback (needed when auth runs on a remote VM)
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Paste redirect URL or code here: ', async (answer) => {
  const code = extractCode(answer);
  if (!code) {
    console.error('No code found.');
    process.exit(1);
  }
  try {
    server.close();
    await exchange(code);
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
});
