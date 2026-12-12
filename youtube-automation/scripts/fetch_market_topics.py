#!/usr/bin/env python3
"""Fetch latest market/business headlines for Asif LinkedIn Market Takes."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "content" / "linkedin" / "market-latest.json"

FEEDS = [
    ("https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EIXIC,%5EDJI&region=US&lang=en-US", "yahoo"),
    ("https://www.cnbc.com/id/100003114/device/rss/rss.html", "cnbc"),
    ("https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069", "cnbc-markets"),
    ("https://www.reutersagency.com/feed/?best-topics=business-finance&post_type=best", "reuters"),
]

UA = "Mozilla/5.0 (compatible; PetshiwuMarketBot/1.0)"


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
                "summary": desc[:400],
                "url": link,
                "published": pub,
                "source": source,
            }
        )
    return items


MARKET_RE = re.compile(
    r"\b(stock|stocks|market|nasdaq|s&p|dow|fed|rate|yield|treasury|"
    r"ipo|earnings|revenue|ai|nvidia|chip|bank|oil|crypto|bitcoin|"
    r"inflation|cpi|gdp|ceo|acquisition|layoff|profit|loss|futures|"
    r"coreweave|anthropic|tesla|apple|microsoft|amazon|meta)\b",
    re.I,
)


def score(item: dict) -> float:
    t = f"{item['title']} {item['summary']}"
    s = 1.0
    if MARKET_RE.search(t):
        s += 3.0
    # Prefer concrete numbers / % moves
    if re.search(r"\d+(\.\d+)?%|\$\d", t):
        s += 2.0
    # Recency proxy: prefer items with published today-ish strings
    if "2026" in item.get("published", "") or "GMT" in item.get("published", ""):
        s += 0.5
    # Harsh-analyst friendly: volatility / miss / cut / probe / lawsuit
    if re.search(r"\b(plunge|crash|miss|cut|slash|probe|lawsuit|fraud|selloff|collapse|warn|spike)\b", t, re.I):
        s += 1.5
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
            all_items.append({"id": f"err-{source}", "title": f"FEED_FAIL {source}", "summary": str(e), "url": "", "published": "", "source": source, "_fail": True})

    clean = [i for i in all_items if not i.get("_fail")]
    # de-dupe by normalized title
    seen = set()
    uniq = []
    for it in clean:
        key = re.sub(r"[^a-z0-9]+", "", it["title"].lower())[:80]
        if key in seen:
            continue
        seen.add(key)
        it["hotScore"] = score(it)
        uniq.append(it)

    uniq.sort(key=lambda x: x["hotScore"], reverse=True)
    top = uniq[: args.limit]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "ok": True,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "count": len(top),
        "topics": top,
    }
    OUT.write_text(json.dumps(payload, indent=2) + "\n")
    print(json.dumps({"ok": True, "file": str(OUT), "count": len(top), "hot": [{"title": t["title"], "score": t["hotScore"]} for t in top[:6]]}, indent=2))


if __name__ == "__main__":
    main()
