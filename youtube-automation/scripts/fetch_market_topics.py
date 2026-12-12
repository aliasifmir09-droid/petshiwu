#!/usr/bin/env python3
"""Fetch hottest public market/business headlines for LinkedIn deep takes.

Prioritize topics that are:
- publicly trending / market-moving right now
- concrete (%, $, named megacaps, Fed/macro)
- not evergreen “should you buy” filler
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "content" / "linkedin" / "market-latest.json"

FEEDS = [
    ("https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EIXIC,%5EDJI&region=US&lang=en-US", "yahoo"),
    ("https://www.cnbc.com/id/100003114/device/rss/rss.html", "cnbc"),
    ("https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069", "cnbc-markets"),
    ("https://www.reutersagency.com/feed/?best-topics=business-finance&post_type=best", "reuters"),
    ("https://feeds.content.dowjones.io/public/rss/mw_topstories", "marketwatch"),
    ("https://www.investing.com/rss/news_25.rss", "investing-markets"),
]

UA = "Mozilla/5.0 (compatible; PetshiwuMarketBot/1.1)"

# Public conversation magnets — megacaps, macro, AI, geopolitics that move tape
HOT_ENTITY_RE = re.compile(
    r"\b(nvidia|nvda|tesla|tsla|apple|aapl|microsoft|msft|amazon|amzn|meta|google|alphabet|"
    r"googl|broadcom|avgo|amd|intel|oracle|salesforce|netflix|coinbase|bitcoin|crypto|"
    r"fed|powell|fomc|cpi|inflation|treasury|yield|nasdaq|s&p|dow|oil|opec|tariff|"
    r"china|ukraine|war|recession|layoff|earnings|ipo|sec|antitrust|ai|openai|"
    r"anthropic|coreweave|jensen|elon|trump)\b",
    re.I,
)

MARKET_RE = re.compile(
    r"\b(stock|stocks|market|shares|rally|selloff|plunge|surge|soar|tumble|"
    r"rate|rates|yield|treasury|ipo|earnings|revenue|chip|bank|futures|"
    r"profit|loss|guidance|downgrade|upgrade|probe|lawsuit)\b",
    re.I,
)

TRENDING_MOVE_RE = re.compile(
    r"\b(plunge|crash|surge|soar|spike|selloff|collapse|wipeout|record|"
    r"all[- ]time high|breakout|miss|beat|slash|cut|hike|probe|lawsuit|"
    r"fraud|ban|tariff|war|ceasefire|shutdown|default)\b",
    re.I,
)

EVERGREEN_RE = re.compile(
    r"\b(should you buy|to buy now|buy now to|with \$\d|entering 20\d\d|"
    r"in 2027|in 2028|dogs of the|beat the s&p|best dividend|"
    r"passive income|how to invest|for beginners|millionaire|"
    r"retire early|these \d+ stocks|index funds to buy)\b",
    re.I,
)

NON_MARKET_RE = re.compile(
    r"\b(movie|tickets|premiere|avengers|dune|celebrity|nba|nfl|"
    r"recipe|horoscope)\b",
    re.I,
)


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read().decode("utf-8", errors="replace")


def strip_html(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", s).strip()


def parse_rss(xml_text: str, source: str) -> list[dict]:
    items = []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return items
    for item in root.findall(".//item"):
        title = strip_html((item.findtext("title") or "").strip())
        link = (item.findtext("link") or "").strip()
        desc = strip_html(item.findtext("description") or "")
        pub = (item.findtext("pubDate") or "").strip()
        if not title:
            continue
        sid = hashlib.sha1(f"{source}|{title}".encode()).hexdigest()[:16]
        items.append(
            {
                "id": f"mkt-{sid}",
                "title": title,
                "summary": desc[:500],
                "url": link,
                "published": pub,
                "source": source,
            }
        )
    return items


def age_hours(published: str) -> float | None:
    if not published:
        return None
    try:
        dt = parsedate_to_datetime(published)
        if dt.tzinfo is None:
            return None
        return max(0.0, (time.time() - dt.timestamp()) / 3600.0)
    except Exception:
        return None


def score(item: dict) -> float:
    t = f"{item['title']} {item['summary']}"
    s = 0.5

    if MARKET_RE.search(t):
        s += 2.0
    if HOT_ENTITY_RE.search(t):
        s += 3.5
    if TRENDING_MOVE_RE.search(t):
        s += 2.5
    # Concrete tape: % moves or dollar figures
    if re.search(r"[+-]?\d+(?:\.\d+)?%|\$\d", t):
        s += 2.0
    # Same-day / fresh news wins over weekend recycles
    age = age_hours(item.get("published", ""))
    if age is not None:
        if age <= 6:
            s += 3.0
        elif age <= 24:
            s += 2.0
        elif age <= 48:
            s += 0.5
        else:
            s -= 2.0
    # Kill evergreen “advice” filler that is not publicly hot
    if EVERGREEN_RE.search(t):
        s -= 6.0
    # Soft demote pure listicles without a hard catalyst
    if re.search(r"^\d+\s+(stocks|reasons|ways|funds)\b", item["title"], re.I) and not TRENDING_MOVE_RE.search(t):
        s -= 2.0
    # Entertainment / non-market noise (even if a verb like "surge" matched)
    if NON_MARKET_RE.search(t):
        s -= 8.0
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=12)
    args = ap.parse_args()

    all_items: list[dict] = []
    for url, source in FEEDS:
        try:
            xml = fetch(url)
            all_items.extend(parse_rss(xml, source))
        except Exception as e:
            all_items.append(
                {
                    "id": f"err-{source}",
                    "title": f"FEED_FAIL {source}",
                    "summary": str(e),
                    "url": "",
                    "published": "",
                    "source": source,
                    "_fail": True,
                }
            )

    clean = [i for i in all_items if not i.get("_fail")]
    seen = set()
    uniq = []
    for it in clean:
        key = re.sub(r"[^a-z0-9]+", "", it["title"].lower())[:80]
        if key in seen:
            continue
        seen.add(key)
        it["hotScore"] = score(it)
        it["ageHours"] = age_hours(it.get("published", ""))
        uniq.append(it)

    # Only keep topics that look publicly hot enough for a deep take
    hot = [i for i in uniq if i["hotScore"] >= 4.0]
    if len(hot) < max(3, args.limit // 2):
        hot = uniq[:]  # fallback if feeds are quiet

    hot.sort(key=lambda x: x["hotScore"], reverse=True)
    top = hot[: args.limit]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "ok": True,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "count": len(top),
        "topics": top,
        "rule": "hot_public_trending_first",
    }
    OUT.write_text(json.dumps(payload, indent=2) + "\n")
    print(
        json.dumps(
            {
                "ok": True,
                "file": str(OUT),
                "count": len(top),
                "hot": [{"title": t["title"], "score": round(t["hotScore"], 1), "ageHours": t.get("ageHours")} for t in top[:8]],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
