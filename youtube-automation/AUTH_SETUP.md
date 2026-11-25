# @petshiwuinc YouTube auth setup

Do this once. **Never paste Client Secret or Refresh Token into chat.**

## A. Google Cloud (5 minutes)

1. Open [Google Cloud Console](https://console.cloud.google.com/) signed in as the **@petshiwuinc owner**.
2. Create or select a project (e.g. `petshiwu-youtube`).
3. **APIs & Services → Library** → enable **YouTube Data API v3**.
4. **APIs & Services → OAuth consent screen**
   - User type: **External**
   - App name: `Petshiwu YouTube Automation`
   - Support email: your email
   - Developer contact: your email
   - Scopes: add
     - `.../auth/youtube`
     - `.../auth/youtube.upload`
     - `.../auth/youtube.force-ssl`
   - Test users: add the same Google account that owns the channel
   - Publish later if you want; **Testing** is fine for your own channel
5. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   - Application type: **Desktop app**
   - Name: `Petshiwu Desktop`
   - Create → copy **Client ID** and **Client Secret**

## B. Put secrets on this machine

In the agent workspace:

```bash
cd youtube-automation
cp .env.example .env
```

Edit `.env` and set:

```
YOUTUBE_CLIENT_ID=.....apps.googleusercontent.com
YOUTUBE_CLIENT_SECRET=.....
```

Also add the same names in Cursor → Cloud Agents → Environment Secrets  
(environment: `aliasifmir09-droid/petshiwu`) so future agents keep access:

- `YOUTUBE_CLIENT_ID`
- `YOUTUBE_CLIENT_SECRET`
- `YOUTUBE_REFRESH_TOKEN` (after step C)
- `YOUTUBE_BLUEBRIEF_REFRESH_TOKEN` (Blue Brief channel)

## C. Connect the channel

```bash
cd youtube-automation
npm install
npm run auth
```

1. Open the printed URL in your browser.
2. Sign in as the channel owner → Allow.
3. When the page fails to load `127.0.0.1`, copy the **full URL** from the address bar.
4. Paste it into the terminal prompt.

Then verify:

```bash
npm run whoami
```

You should see channel title **Petshiwu** / `@petshiwuinc`.

## D. Tell the agent

Reply in chat with only:

`AUTH DONE`

Do **not** paste secrets. The agent will run `npm run whoami` to confirm.

## E. Cadence — live every 2 hours (no YouTube schedule)

YouTube `publishAt` scheduling is **disabled**. Videos go live immediately.

| Channel | Pattern |
|---|---|
| **@petshiwuinc** | Music-only Short every **2 hours** (up to 12/day) via `petshiwu-loop.sh` |
| **@thebluebriefnyc** | Latest/hot news Short every **2 hours** via `bluebrief-loop.sh` |

```bash
# one Petshiwu Short now
node scripts/publish-petshiwu-live.mjs --privacy public

# one Blue Brief Short now
node scripts/publish-bluebrief-live.mjs --count 1 --privacy public --env .env.bluebrief

# start both loops (plus LinkedIn 3 text posts)
bash scripts/restart-all-loops.sh
```

GitHub Actions `youtube-daily-short.yml` / `youtube-bluebrief-2h.yml` are live-upload backups (also every 2 hours). Prefer the tmux loops on the agent machine — Actions may be blocked by billing.

## F. The Blue Brief (`@thebluebriefnyc`)

```bash
# local env (gitignored)
# YOUTUBE_CLIENT_ID / SECRET + bluebrief refresh token → .env.bluebrief

npm run publish:bluebrief -- --count 1 --privacy public --env .env.bluebrief
```

Music: drop the exact channel bed at `assets/bluebrief/news-bed.wav` (or use `news-bed.mp3`).

## Audio

Both channels use `assets/channel-music.mp3` only — **no TTS voiceover**. Replace that file to change the bed.
