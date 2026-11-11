#!/usr/bin/env python3
"""Fetch hottest / latest NYC + US headlines for The Blue Brief (30-min live cadence)."""

from __future__ import annotations

import hashlib
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POSTED_PATH = ROOT / "content" / "bluebrief-posted.json"
OUT_PATH = ROOT / "content" / "bluebrief-latest.json"

# Prefer last-hour + breaking-oriented queries for "live and hot"
FEEDS = [
    ("NYC 1h", "https://news.google.com/rss/search?q=New+York+City+when:1h&hl=en-US&gl=US&ceid=US:en"),
    ("NY breaking 1h", "https://news.google.com/rss/search?q=%22New+York%22+(breaking+OR+shooting+OR+arrest+OR+mayor+OR+MTA+OR+subway+OR+Hochul)+when:1h&hl=en-US&gl=US&ceid=US:en"),
    ("US top", "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en"),
    ("US 1h", "https://news.google.com/rss/search?q=United+States+when:1h&hl=en-US&gl=US&ceid=US:en"),
    ("NYC 1d backup", "https://news.google.com/rss/search?q=New+York+City+when:1d&hl=en-US&gl=US&ceid=US:en"),
]

SOFT = re.compile(
    r"\b(where to eat|restaurant|merch|broadway star|shopping|gift guide|"
    r"best brunch|recipe|horoscope|celebrity style|outfit|skincare|"
    r"retail experiences|what to wear|dating)\b",
    re.I,
)
HOT = re.compile(
    r"\b(breaking|live|just in|arrest|shot|shooting|killed|dead|crash|"
    r"fire|explosion|evacuat|mayor|governor|hochul|adams|trump|senate|"
    r"house|midterm|election|indict|verdict|subway|mta|nypd|fbi|ice|"
    r"inflation|stocks?|dow|layoff|strike|protest|storm|flood|emergency)\b",
    re.I,
)


def load_posted() -> set[str]:
    if not POSTED_PATH.exists():
        return set()
    return set(json.loads(POSTED_PATH.read_text()).get("ids", []))


def save_posted(ids: set[str]) -> None:
    POSTED_PATH.parent.mkdir(parents=True, exist_ok=True)
    POSTED_PATH.write_text(
        json.dumps({"ids": sorted(ids), "updatedAt": datetime.now(timezone.utc).isoformat()}, indent=2)
    )


def story_id(title: str, link: str) -> str:
    raw = f"{title.strip().lower()}|{urllib.parse.urlparse(link).path}"
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def clean_title(title: str) -> str:
    title = re.sub(r"\s+", " ", title).strip()
    title = re.sub(r"\s+-\s+[^-]+$", "", title).strip()
    return title[:110]


def captions(title: str) -> list[str]:
    t = clean_title(title)
    words = t.split()
    chunks, cur = [], []
    for w in words:
        cur.append(w)
        if len(" ".join(cur)) >= 42:
            chunks.append(" ".join(cur))
            cur = []
    if cur:
        chunks.append(" ".join(cur))
    while len(chunks) < 3:
        chunks.append(chunks[-1] if chunks else t)
    return chunks[:4]


def hot_score(item: dict) -> float:
    title = item["title"]
    score = 0.0
    if HOT.search(title):
        score += 40
    if SOFT.search(title):
        score -= 80
    # recency
    if item.get("published"):
        try:
            dt = datetime.fromisoformat(item["published"])
            age_h = (datetime.now(timezone.utc) - dt).total_seconds() / 3600.0
            score += max(0, 50 - age_h * 8)  # fresher = hotter
        except Exception:
            pass
    # NYC / NY bias for this channel
    if re.search(r"\b(nyc|new york|brooklyn|queens|bronx|manhattan|hochul|adams|mta|nypd)\b", title, re.I):
        score += 15
    # feed priority
    if "1h" in item.get("feed", ""):
        score += 10
    if item.get("feed") == "US top":
        score += 8
    return score


def fetch_feed(name: str, url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 BlueBriefBot/1.0"})
    raw = urllib.request.urlopen(req, timeout=25).read()
    root = ET.fromstring(raw)
    items = []
    for item in root.findall(".//item"):
        title = clean_title((item.findtext("title") or "").strip())
        link = (item.findtext("link") or "").strip()
        source_el = item.find("source")
        source = (source_el.text or name).strip() if source_el is not None else name
        pub = item.findtext("pubDate")
        published = None
        if pub:
            try:
                published = parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat()
            except Exception:
                published = None
        if not title or not link or len(title) < 28:
            continue
        if SOFT.search(title):
            continue
        items.append({
            "title": title,
            "link": link,
            "source": source,
            "published": published,
            "feed": name,
        })
    return items


def build_topic(item: dict, bg_index: int) -> dict:
    sid = story_id(item["title"], item["link"])
    caps = captions(item["title"])
    return {
        "id": f"bb-{sid}",
        "storyId": sid,
        "youtubeTitle": item["title"][:95],
        "description": (
            f"{item['title']}\n\n"
            f"(via {item['source']})\n\n"
            "The Blue Brief — New York and America's news without the jargon.\n"
            "#shorts #nyc #news #breaking #thebluebrief"
        ),
        "tags": "nyc,news,breaking,newyork,thebluebrief,shorts",
        "source": item["source"],
        "link": item["link"],
        "published": item["published"],
        "hotScore": item.get("hotScore", 0),
        "voiceLines": caps,  # captions only (no TTS)
        "background": f"nyc{(bg_index % 5) + 1}.jpg",
        "captions": caps,
        "brand": "THE BLUE BRIEF",
    }


def main(limit: int = 20) -> list[dict]:
    posted = load_posted()
    seen = set(posted)
    pooled: list[dict] = []
    for name, url in FEEDS:
        try:
            pooled.extend(fetch_feed(name, url))
        except Exception as e:
            print(json.dumps({"feedError": name, "error": str(e)}))

    # dedupe by story id keeping highest score candidate
    best: dict[str, dict] = {}
    for item in pooled:
        sid = story_id(item["title"], item["link"])
        item["hotScore"] = hot_score(item)
        item["_sid"] = sid
        prev = best.get(sid)
        if prev is None or item["hotScore"] > prev["hotScore"]:
            best[sid] = item

    ranked = sorted(best.values(), key=lambda x: (x["hotScore"], x.get("published") or ""), reverse=True)

    topics = []
    for item in ranked:
        sid = item["_sid"]
        if sid in seen:
            continue
        seen.add(sid)
        topics.append(build_topic(item, len(topics)))
        if len(topics) >= limit:
            break

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "count": len(topics),
        "topics": topics,
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2))
    print(json.dumps({
        "ok": True,
        "count": len(topics),
        "file": str(OUT_PATH),
        "hot": [{"title": t["youtubeTitle"], "score": t.get("hotScore")} for t in topics[:8]],
    }, indent=2))
    return topics


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--mark-posted", default=None)
    args = ap.parse_args()
    if args.mark_posted:
        posted = load_posted()
        for sid in args.mark_posted.split(","):
            if sid.strip():
                posted.add(sid.strip())
        save_posted(posted)
        print(json.dumps({"marked": args.mark_posted, "totalPosted": len(posted)}))
    else:
        main(args.limit)
