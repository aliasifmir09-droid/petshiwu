# Asif LinkedIn daily autopost

Profile: [asifmirani92](https://www.linkedin.com/in/asifmirani92)

## How the channel ran before

- Voice: sharp hook → critical markets/finance take → founder lesson → optional question
- Topics: IPOs, AI capex/revenue misses, Fed/rates, credit, governance, tape rotations
- Cadence: frequent posts (often daily clusters around market opens / major headlines)
- Target schedule for automation: **every day 08:00 America/New_York**

## Locked content formula

1. **Top market trending topic** (latest / same-day only)
2. **Analysis**
3. **Negative effects**
4. **Best opinion**

Freshness rules:
- Pull live RSS + market pages every run
- Prefer newest Gemini models (`gemini-flash-latest`, then 3.x flash)
- Ground with Google Search when the model supports it
- Never recycle old stories unless they are today's #1 tape

Engagement rules (every post):
- Sharp closing question for comments
- Always attach high-reach hashtags
- Core tags: `#markets #StockMarket #Investing #Finance #Trading #Founders #Entrepreneurship #BusinessStrategy #analyst #MarketTake #WallStreet #RiskManagement`
- Plus 3–6 timely tags from the story (`#AI`, `#OpenAI`, `#Nvidia`, `#Fed`, etc.)

Video rules:
- Match channel style (9:16 MARKET TAKE overlays)
- Video duration must not exceed music duration
- Music only (no voiceover)
- Daily mix target: 8 posts, 4 of them music-only videos

## Local dry run

```bash
GEMINI_API_KEY=... DRY_RUN=1 node scripts/asifLinkedInDailyPost.mjs
```

## Publish

```bash
GEMINI_API_KEY=... \
LINKEDIN_ACCESS_TOKEN=... \
LINKEDIN_PERSON_URN=urn:li:person:... \
node scripts/asifLinkedInDailyPost.mjs
```

## GitHub Actions secrets

- `GEMINI_API_KEY`
- `LINKEDIN_ACCESS_TOKEN` (must be fresh; vault token was expired as of Dec 2026)
- `LINKEDIN_PERSON_URN` (optional if token can call `/v2/userinfo`)

Workflow: `.github/workflows/asif-linkedin-daily.yml`
