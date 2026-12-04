#!/usr/bin/env node
/**
 * Asif LinkedIn daily financial critical-analysis post.
 *
 * Channel: https://www.linkedin.com/in/asifmirani92
 * Cadence: every day at 08:00 America/New_York (see workflow)
 *
 * Content formula (matches how the channel was run):
 *   1) Top market trending topic (LATEST / same-day only)
 *   2) Analysis
 *   3) Negative effects
 *   4) Best opinion
 *
 * Env:
 *   GEMINI_API_KEY          required to draft
 *   LINKEDIN_ACCESS_TOKEN   required to publish (omit / DRY_RUN=1 to draft only)
 *   LINKEDIN_PERSON_URN     optional (urn:li:person:...); fetched via /v2/userinfo when missing
 *   LINKEDIN_AUTHOR_URN     alias of LINKEDIN_PERSON_URN
 *   DRY_RUN=1               draft + print, never publish
 *   MARKET_BRIEF            optional override brief (skips live headline fetch)
 *
 * Usage:
 *   DRY_RUN=1 node scripts/asifLinkedInDailyPost.mjs
 *   node scripts/asifLinkedInDailyPost.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const GEMINI_API_KEY = String(process.env.GEMINI_API_KEY || '').trim();
const LINKEDIN_ACCESS_TOKEN = String(process.env.LINKEDIN_ACCESS_TOKEN || '').trim();
const LINKEDIN_PERSON_URN = String(
  process.env.LINKEDIN_PERSON_URN || process.env.LINKEDIN_AUTHOR_URN || ''
).trim();
const DRY_RUN = String(process.env.DRY_RUN || '').trim() === '1' || !LINKEDIN_ACCESS_TOKEN;
const MARKET_BRIEF_OVERRIDE = String(process.env.MARKET_BRIEF || '').trim();

// Prefer newest aliases/models first — always latest available for this key.
const GEMINI_MODELS = [
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-pro-latest',
];

const STYLE_RULES = `
You write as Asif Ali (Founder & CEO @ Petshiwu | MD, Xpress Investment) for LinkedIn.
Voice from prior channel posts: sharp hook, skeptical owner mindset, critical analyst,
plain language, short paragraphs, no emoji, no fluff, no "as an AI", no disclaimers.

FRESHNESS RULE (hard):
- Use ONLY the latest market story from the last 24 hours / today's session.
- Do NOT recycle older Anthropic/OpenAI posts unless they are the #1 tape TODAY.
- If multiple stories compete, pick the single most market-moving one RIGHT NOW.

CONTENT FORMULA — required, natural flow (do NOT label sections with headings):
1) Top market trending topic — name today's #1 latest tape / headline.
2) Analysis — what the latest numbers/move actually mean.
3) Negative effects — who gets hurt, what breaks, second-order risk.
4) Best opinion — one clear actionable stance for founders/operators/investors.

ENGAGEMENT RULE (hard — every post):
- End with one sharp question that invites comments.
- Always include high-reach hashtags (mix core + trending topic tags).
- Core set every time: #markets #StockMarket #Investing #Finance #Trading #Founders #Entrepreneurship #BusinessStrategy #analyst #MarketTake #WallStreet #RiskManagement
- Add 3-6 timely tags from the story (examples: #AI #OpenAI #Nvidia #Fed #TechStocks #MarketCrash).
- Keep hashtags on their own final lines. No emoji spam.

Length: 110-190 words. Use ONLY facts from the latest brief / grounded search. Do not invent precise filings numbers.
`.trim();

async function fetchText(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; PetshiwuMarketBot/1.0; +https://www.petshiwu.com)',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Cache-Control': 'no-cache',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}: ${text.slice(0, 240)}`);
  }
  return text;
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRssItems(xml, limit = 12) {
  const items = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of blocks.slice(0, limit)) {
    const title = (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/i) ||
      block.match(/<title>(.*?)<\/title>/i) || [, ''])[1]
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .trim();
    const pubDate = (block.match(/<pubDate>(.*?)<\/pubDate>/i) || [, ''])[1].trim();
    const desc = (block.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/i) ||
      block.match(/<description>(.*?)<\/description>/i) || [, ''])[1];
    items.push({
      title,
      pubDate,
      description: stripHtml(desc).slice(0, 280),
    });
  }
  return items.filter((i) => i.title);
}

async function collectMarketBrief() {
  if (MARKET_BRIEF_OVERRIDE) return MARKET_BRIEF_OVERRIDE;

  const today = new Date().toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  // Live/latest wire sources (RSS first — fresher + structured timestamps).
  const rssSources = [
    'https://finance.yahoo.com/news/rssindex',
    'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    'https://feeds.reuters.com/reuters/businessNews',
    'https://www.marketwatch.com/rss/topstories',
  ];

  const htmlSources = [
    'https://finance.yahoo.com/',
    'https://www.cnbc.com/markets/',
  ];

  const chunks = [`AS_OF America/New_York: ${today}`, 'REQUIREMENT: use only latest same-day / last-24h market movers.'];

  for (const url of rssSources) {
    try {
      const xml = await fetchText(url);
      const items = extractRssItems(xml, 10);
      const lines = items.map(
        (i, idx) => `${idx + 1}. [${i.pubDate || 'no-date'}] ${i.title} — ${i.description}`
      );
      chunks.push(`LATEST RSS ${url}\n${lines.join('\n') || '(no items)'}`);
    } catch (err) {
      chunks.push(`LATEST RSS ${url}\n(fetch failed: ${err.message})`);
    }
  }

  for (const url of htmlSources) {
    try {
      const html = await fetchText(url);
      const text = stripHtml(html).slice(0, 2500);
      chunks.push(`LATEST PAGE ${url}\n${text}`);
    } catch (err) {
      chunks.push(`LATEST PAGE ${url}\n(fetch failed: ${err.message})`);
    }
  }

  return chunks.join('\n\n');
}

async function geminiGenerate(prompt, { grounded = true } = {}) {
  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required');
  }

  let lastErr;
  for (const model of GEMINI_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const body = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.55, maxOutputTokens: 800 },
    };
    // Ground with Google Search so the model can verify latest tape when supported.
    if (grounded) {
      body.tools = [{ google_search: {} }];
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        // Retry without grounding if tool unsupported for this model.
        if (grounded) {
          try {
            const retryBody = {
              contents: body.contents,
              generationConfig: body.generationConfig,
            };
            const res2 = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(retryBody),
            });
            const data2 = await res2.json();
            if (!res2.ok) {
              lastErr = new Error(`${model}: ${JSON.stringify(data2).slice(0, 400)}`);
              continue;
            }
            const text2 =
              data2?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
            if (!text2.trim()) {
              lastErr = new Error(`${model}: empty response (ungrounded retry)`);
              continue;
            }
            return { model: `${model} (ungrounded-fallback)`, text: text2.trim(), raw: data2 };
          } catch (err) {
            lastErr = err;
            continue;
          }
        }
        lastErr = new Error(`${model}: ${JSON.stringify(data).slice(0, 400)}`);
        continue;
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!text.trim()) {
        lastErr = new Error(`${model}: empty response`);
        continue;
      }
      return { model, text: text.trim(), raw: data };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All Gemini models failed');
}

async function draftPost(marketBrief) {
  const prompt = `${STYLE_RULES}

LATEST MARKET BRIEF (prefer items with newest timestamps; ignore stale/old recycled angles):
${marketBrief}

Also use live Google Search grounding if available to confirm the #1 latest market-moving story TODAY.

Write ONE LinkedIn post now. Latest only.`;

  return geminiGenerate(prompt, { grounded: true });
}

async function resolveAuthorUrn(token) {
  if (LINKEDIN_PERSON_URN) return LINKEDIN_PERSON_URN;

  const res = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`LinkedIn userinfo failed: ${JSON.stringify(data).slice(0, 500)}`);
  }
  if (!data.sub) {
    throw new Error('LinkedIn userinfo missing sub (person id)');
  }
  return `urn:li:person:${data.sub}`;
}

async function publishLinkedIn(token, authorUrn, commentary) {
  const payload = {
    author: authorUrn,
    commentary,
    visibility: 'PUBLIC',
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  };

  const res = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'LinkedIn-Version': '202411',
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify(payload),
  });

  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = { raw: raw.slice(0, 800) };
  }

  if (!res.ok) {
    const ugc = {
      author: authorUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: { text: commentary },
          shareMediaCategory: 'NONE',
        },
      },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    };
    const res2 = await fetch('https://api.linkedin.com/v2/ugcPosts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify(ugc),
    });
    const raw2 = await res2.text();
    let data2;
    try {
      data2 = JSON.parse(raw2);
    } catch {
      data2 = { raw: raw2.slice(0, 800) };
    }
    if (!res2.ok) {
      throw new Error(
        `LinkedIn publish failed.\nREST posts: ${res.status} ${JSON.stringify(data).slice(0, 500)}\nugcPosts: ${res2.status} ${JSON.stringify(data2).slice(0, 500)}`
      );
    }
    return { api: 'ugcPosts', status: res2.status, data: data2 };
  }

  return { api: 'rest/posts', status: res.status, data, id: res.headers.get('x-restli-id') };
}

function saveArtifact(name, content) {
  const outDir = process.env.ARTIFACTS_DIR || join(ROOT, 'tmp', 'linkedin-autopost');
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return path;
}

async function main() {
  console.log(`[asif-linkedin] dryRun=${DRY_RUN} starting (latest-only mode)`);

  const brief = await collectMarketBrief();
  const briefPath = saveArtifact(`market-brief-${Date.now()}.txt`, brief);
  console.log(`[asif-linkedin] latest market brief -> ${briefPath}`);

  const { model, text } = await draftPost(brief);
  const postPath = saveArtifact(`draft-post-${Date.now()}.txt`, text);
  console.log(`[asif-linkedin] drafted with ${model} -> ${postPath}`);
  console.log('\n----- LATEST DRAFT POST -----\n');
  console.log(text);
  console.log('\n-----------------------------\n');

  // Also mirror into /opt/cursor/artifacts when available for cloud walkthroughs.
  try {
    mkdirSync('/opt/cursor/artifacts', { recursive: true });
    writeFileSync('/opt/cursor/artifacts/asif_linkedin_latest_draft.txt', text);
    writeFileSync('/opt/cursor/artifacts/asif_linkedin_latest_brief.txt', brief.slice(0, 12000));
  } catch {
    // ignore if artifacts mount unavailable
  }

  if (DRY_RUN) {
    console.log(
      '[asif-linkedin] DRY RUN — not publishing (set LINKEDIN_ACCESS_TOKEN and unset DRY_RUN to publish)'
    );
    return;
  }

  const authorUrn = await resolveAuthorUrn(LINKEDIN_ACCESS_TOKEN);
  console.log(`[asif-linkedin] author ${authorUrn}`);
  const result = await publishLinkedIn(LINKEDIN_ACCESS_TOKEN, authorUrn, text);
  const resultPath = saveArtifact(`publish-result-${Date.now()}.json`, result);
  console.log(`[asif-linkedin] published via ${result.api} status=${result.status} -> ${resultPath}`);
}

main().catch((err) => {
  console.error('[asif-linkedin] FAILED', err);
  process.exit(1);
});
