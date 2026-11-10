#!/usr/bin/env python3
"""Fetch latest NYC / US news headlines for The Blue Brief."""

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

FEEDS = [
    ("Google News NYC", "https://news.google.com/rss/search?q=New+York+City+when:1d&hl=en-US&gl=US&ceid=US:en"),
    ("Google News NY State", "https://news.google.com/rss/search?q=New+York+State+when:1d&hl=en-US&gl=US&ceid=US:en"),
    ("Google News US Top", "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en"),
]


def load_posted() -> set[str]:
    if not POSTED_PATH.exists():
        return set()
    data = json.loads(POSTED_PATH.read_text())
    return set(data.get("ids", []))


def save_posted(ids: set[str]) -> None:
    POSTED_PATH.parent.mkdir(parents=True, exist_ok=True)
    POSTED_PATH.write_text(json.dumps({"ids": sorted(ids), "updatedAt": datetime.now(timezone.utc).isoformat()}, indent=2))


def story_id(title: str, link: str) -> str:
    raw = f"{title.strip().lower()}|{urllib.parse.urlparse(link).path}"
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def clean_title(title: str) -> str:
    title = re.sub(r"\s+", " ", title).strip()
    # Google News often appends " - Source"
    title = re.sub(r"\s+-\s+[^-]+$", "", title).strip()
    return title[:110]


def plain_english_lines(title: str) -> list[str]:
    t = clean_title(title)
    return [
        t if t.endswith("?") or t.endswith(".") else f"{t}.",
        "Here's what matters, in plain English.",
        "This is developing — details can change fast.",
        "Follow The Blue Brief for the next update.",
    ]


def captions(title: str) -> list[str]:
    t = clean_title(title)
    # Split into readable caption beats for on-screen text
    words = t.split()
    chunks = []
    cur = []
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


def fetch_feed(name: str, url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 BlueBriefBot/1.0"})
    raw = urllib.request.urlopen(req, timeout=25).read()
    root = ET.fromstring(raw)
    items = []
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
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
        if not title or not link:
            continue
        items.append({
            "title": clean_title(title),
            "link": link,
            "source": source,
            "published": published,
            "feed": name,
        })
    return items


def build_topic(item: dict, bg_index: int) -> dict:
    sid = story_id(item["title"], item["link"])
    voices = plain_english_lines(item["title"])
    caps = captions(item["title"])
    bg = f"nyc{(bg_index % 5) + 1}.jpg"
    return {
        "id": f"bb-{sid}",
        "storyId": sid,
        "youtubeTitle": item["title"][:95],
        "description": (
            f"{item['title']}\n\n"
            f"(via {item['source']})\n\n"
            "The Blue Brief — New York and America's news without the jargon.\n"
            "#shorts #nyc #news #thebluebrief"
        ),
        "tags": "nyc,news,newyork,thebluebrief,shorts,breaking",
        "source": item["source"],
        "link": item["link"],
        "published": item["published"],
        "voiceLines": voices,
        "background": bg,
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

    # newest first when published known
    pooled.sort(key=lambda x: x.get("published") or "", reverse=True)

    topics = []
    for item in pooled:
        sid = story_id(item["title"], item["link"])
        if sid in seen:
            continue
        # skip very short/garbage titles
        if len(item["title"]) < 28:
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
    print(json.dumps({"ok": True, "count": len(topics), "file": str(OUT_PATH), "titles": [t["youtubeTitle"] for t in topics[:8]]}, indent=2))
    return topics


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--mark-posted", default=None, help="Comma-separated story ids to mark posted")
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
