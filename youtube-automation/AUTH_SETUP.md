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

## E. Daily schedule (7 Shorts)

Cadence: **8am, 10am, 12pm, 2pm, 4pm, 6pm, 8pm America/New_York** — new topic each slot.

```bash
# rebuild 30-day topic bank (7/day)
/tmp/ytvenv/bin/python scripts/generate_topic_bank.py

# render + upload/schedule one calendar day
npm run publish:daily -- --privacy public
```

GitHub Action `youtube-daily-short.yml` runs ~07:10 ET and schedules all 7 via `publishAt`.
Repo secrets required: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`.


## F. The Blue Brief (`@thebluebriefnyc`)

Cadence: **latest news every 30 minutes** (not evergreen topic bank).

```bash
# local env (gitignored)
# YOUTUBE_CLIENT_ID / SECRET + youtube:bluebrief_refresh_token from vault → .env.bluebrief

npm run publish:bluebrief -- --count 1 --privacy public --env .env.bluebrief
```

GitHub Action: `youtube-bluebrief-30min.yml`  
Secret: `YOUTUBE_BLUEBRIEF_REFRESH_TOKEN` (plus shared client id/secret).

Music: drop the exact channel bed at `assets/bluebrief/news-bed.wav` (YouTube rip is bot-blocked).


## Audio
Both channels use `assets/channel-music.mp3` only — **no TTS voiceover**. Replace that file to change the bed.
