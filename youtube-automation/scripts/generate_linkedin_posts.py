#!/usr/bin/env python3
"""Generate LinkedIn text/video packs: hot topic → deep analysis → critic opinion.

Style: public-trending catalyst first, then analyst-grade critique (not cheerleading),
then a clear personal take. Videos stay caption+music only — never voiceover/TTS.
"""

from __future__ import annotations

import argparse
import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LATEST = ROOT / "content" / "linkedin" / "market-latest.json"
POSTED = ROOT / "content" / "linkedin" / "posted.json"
OUT_DIR = ROOT / "content" / "linkedin" / "queue"
BGS = ["manhattan", "tower", "rain", "bridge", "lobby", "wallst"]

NO_VOICEOVER = True


def load_posted() -> set[str]:
    if not POSTED.exists():
        return set()
    data = json.loads(POSTED.read_text())
    return set(data.get("topicIds", []))


def extract_metric(title: str, summary: str) -> str | None:
    blob = f"{title} {summary}"
    m = re.search(r"([+-]?\d+(?:\.\d+)?%)", blob)
    if m:
        return m.group(1)
    m = re.search(r"(\$\d+(?:\.\d+)?\s*[BbMmTt](?:illion)?)", blob)
    if m:
        return m.group(1).replace("illion", "").replace(" ", "")
    return None


def critic_lens(title: str, summary: str) -> dict:
    """Pick the analyst critique angle from the headline."""
    t = f"{title} {summary}".lower()
    metric = extract_metric(title, summary)

    if any(k in t for k in ("fed", "cpi", "inflation", "rate", "powell", "fomc", "treasury", "yield")):
        return {
            "angle": "macro_critique",
            "metric": metric or "MACRO",
            "what": "A macro print or Fed path is moving public risk appetite in real time.",
            "analysis": (
                "Rates reset the discount rate on every long-duration story — AI, growth software, "
                "and speculative beta. Hot CPI / hawkish speak tightens financial conditions even "
                "when earnings narratives still sound fine. Liquidity is policy; hope is not a hedge."
            ),
            "critique": (
                "Most commentary still trades fairy tales: soft landing playlists while the curve and "
                "real yields argue otherwise. If a thesis needs cuts to work, it is a duration bet "
                "wearing an operating-company costume."
            ),
            "opinion": (
                "My analyst take: underwrite cash coverage and refinancing risk first. "
                "I do not buy narratives that only work in a lower-rate fantasy."
            ),
            "tags": "#markets #Fed #inflation #analyst #Founders",
        }

    if any(k in t for k in ("meta", "apple", "microsoft", "amazon", "google", "alphabet", "tesla", "broadcom")):
        return {
            "angle": "megacap_critique",
            "metric": metric or "MEGACAP",
            "what": "A megacap move is driving the public market conversation today.",
            "analysis": (
                "Index-heavy names set the mood for the whole tape. Relative strength while the "
                "benchmark slides can be skill — or just factor / narrative rotation. Cash burn, "
                "buybacks, regulation, and competitive intensity decide whether the rally sticks."
            ),
            "critique": (
                "Crowd takes treat a one-week pop as a thesis. Analyst discipline asks: what changed "
                "in free cash flow, incremental ROIC, and downside if AI spend disappoints? "
                "Price is not validation."
            ),
            "opinion": (
                "My take: respect the tape, distrust the victory lap. I stay critical until the "
                "cash statement confirms the story."
            ),
            "tags": "#markets #megacaps #analyst #Founders",
        }

    if any(k in t for k in ("nvidia", "jensen", "huang", "nvda", "chip", "gpu", "ai infrastructure", "coreweave")) or re.search(r"\bai\b", t):
        return {
            "angle": "ai_capex_critique",
            "metric": metric or "AI",
            "what": "AI / semiconductor tape is dominating public attention again.",
            "analysis": (
                "Demand can be real and the equity still mispriced. Capex, leverage, customer "
                "concentration, and governance can punish multiples faster than revenue beats can heal them. "
                "A bounce after a wipeout is price action — not proof the underwriting improved."
            ),
            "critique": (
                "The cheerleading class confuses GPU scarcity with free cash flow. "
                "If compute growth cannot clearly service debt, or if key-person / governance risk "
                "can erase hundreds of billions in two sessions, the multiple deserves a discount."
            ),
            "opinion": (
                "Harsh analyst view: I buy coverage and durable unit economics, not AI vibes. "
                "Prove the cash covers the note — then talk about the next cycle."
            ),
            "tags": "#markets #AI #semiconductors #analyst #risk",
        }

    if any(k in t for k in ("crypto", "bitcoin", "coinbase", " eth", "btc")):
        return {
            "angle": "crypto_critique",
            "metric": metric or "CRYPTO",
            "what": "Crypto is back in the public trend cycle.",
            "analysis": (
                "Crypto beta still trades liquidity and risk appetite more than discounted cash flows. "
                "Correlation with tech / rates regimes matters as much as any protocol roadmap."
            ),
            "critique": (
                "Most public takes are momentum cosplay. Without a clear catalyst beyond “number go up,” "
                "this is speculation with a marketing department."
            ),
            "opinion": (
                "Analyst stance: size it like a risk sleeve, not a religion. I critique the narrative "
                "until flows and structure explain the move."
            ),
            "tags": "#crypto #markets #analyst #risk",
        }

    if any(k in t for k in ("layoff", "job", "unemployment", "hiring", "labor")):
        return {
            "angle": "labor_critique",
            "metric": metric or "LABOR",
            "what": "Labor / layoff headlines are hitting the public feed.",
            "analysis": (
                "Headcount cuts can be efficiency — or demand destruction wearing a productivity slide. "
                "Watch whether revenue growth and margins move together, or if “AI efficiency” is cover "
                "for a slowing top line."
            ),
            "critique": (
                "PR frames layoffs as strategy. Analysts ask about backlog, churn, and whether the "
                "remaining org can still ship. Cheerleading “leaner” ignores execution risk."
            ),
            "opinion": (
                "My view: protect cash and talent density. I do not clap for cuts that paper over "
                "a broken growth model."
            ),
            "tags": "#markets #labor #analyst #Founders",
        }

    # Generic public-market critic
    return {
        "angle": "tape_critique",
        "metric": metric or "NOW",
        "what": "This is what the public market feed is arguing about right now.",
        "analysis": (
            f"Context: {summary[:280] if summary else title}. "
            "Separate the catalyst from the story people want to believe. Ask what must stay true "
            "for the move to continue: cash flows, policy, or just positioning."
        ),
        "critique": (
            "Most of the tape still confuses a bounce with a thesis. Volume is not validation. "
            "If the ugly parts of the underwriting do not harden, the story dies on schedule."
        ),
        "opinion": (
            "Critic / analyst take: I care about coverage and second-order risk, not applause. "
            "Numbers first. Excuses later."
        ),
        "tags": "#markets #analyst #Founders #opinion",
    }


def deep_analyst_caption(title: str, summary: str) -> dict:
    """Hot topic + deep analysis + critic opinion for LinkedIn text."""
    lens = critic_lens(title, summary)
    metric = lens["metric"]
    short = title if len(title) < 96 else title[:93] + "…"

    context = (
        (summary[:240] + ("…" if len(summary) > 240 else ""))
        if summary
        else "This is driving the public market conversation today."
    )
    caption = (
        f"{title}\n\n"
        f"What’s happening\n"
        f"{lens['what']}\n"
        f"{context}\n\n"
        f"Deep analysis\n"
        f"{lens['analysis']}\n\n"
        f"Critic / analyst view\n"
        f"{lens['critique']}\n\n"
        f"My take\n"
        f"{lens['opinion']}\n\n"
        f"{lens['tags']}"
    )

    scenes = [
        {"bg": BGS[0], "layout": "metric", "tone": "amber", "metric": metric, "hook": short, "body": "Public tape. Hot now."},
        {"bg": BGS[1], "layout": "statement", "tone": "amber", "hook": "Deep analysis beats headlines.", "body": lens["what"][:90]},
        {"bg": BGS[2], "layout": "statement", "tone": "amber", "hook": "Critic lens: underwrite the ugly parts.", "body": "Price action is not a thesis."},
        {"bg": BGS[4], "layout": "statement", "tone": "amber", "hook": "Analyst discipline > cheerleading.", "body": lens["critique"][:90]},
        {"bg": BGS[5], "layout": "closer", "tone": "amber", "hook": "My take: coverage over applause.", "body": "Numbers first. Excuses later."},
    ]
    return {
        "angle": lens["angle"],
        "metric": metric,
        "hook": short,
        "body": "Deep analysis. Critic take.",
        "caption": caption,
        "scenes": scenes,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--videos", type=int, default=0, help="0–4 video packs (default 0 = text only)")
    ap.add_argument("--texts", type=int, default=3, help="text/word posts (default 3)")
    args = ap.parse_args()
    args.videos = max(0, min(4, args.videos))
    args.texts = max(0, args.texts)
    if args.videos == 0 and args.texts == 0:
        raise SystemExit("Need --videos and/or --texts > 0")

    latest = json.loads(LATEST.read_text())
    topics = latest.get("topics") or []
    # Prefer highest hotScore first
    topics = sorted(topics, key=lambda t: float(t.get("hotScore") or 0), reverse=True)
    posted = load_posted()
    unused = [t for t in topics if t["id"] not in posted and not t.get("_fail")]
    if not unused:
        unused = [t for t in topics if not t.get("_fail")]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    packs = []
    v_left, t_left = args.videos, args.texts
    for i, topic in enumerate(unused):
        if v_left == 0 and t_left == 0:
            break
        kind = "video" if (v_left > 0 and (t_left == 0 or i % 2 == 0)) else "text"
        if kind == "video" and v_left == 0:
            kind = "text"
        if kind == "text" and t_left == 0:
            kind = "video"
        take = deep_analyst_caption(topic["title"], topic.get("summary") or "")
        pack_id = f"{kind}-{topic['id']}-{int(time.time())}-{i}"
        pack = {
            "packId": pack_id,
            "kind": kind,
            "topicId": topic["id"],
            "title": topic["title"],
            "source": topic.get("source"),
            "url": topic.get("url"),
            "hotScore": topic.get("hotScore"),
            "caption": take["caption"],
            "angle": take["angle"],
            "voiceover": False,
            "musicOnly": True,
            "scenes": take["scenes"] if kind == "video" else [],
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        if kind == "video":
            topic_path = OUT_DIR / f"{pack_id}.topic.json"
            topic_path.write_text(
                json.dumps(
                    {
                        "id": pack_id,
                        "title": topic["title"],
                        "caption": take["caption"],
                        "scenes": take["scenes"],
                        "voiceover": False,
                    },
                    indent=2,
                )
                + "\n"
            )
            pack["topicJson"] = str(topic_path)
            v_left -= 1
        else:
            t_left -= 1
        pack_path = OUT_DIR / f"{pack_id}.json"
        pack_path.write_text(json.dumps(pack, indent=2) + "\n")
        pack["file"] = str(pack_path)
        packs.append(pack)

    manifest = {
        "ok": True,
        "voiceover": False,
        "musicOnly": True,
        "style": "hot_topic_deep_analysis_critic_opinion",
        "videos": sum(1 for p in packs if p["kind"] == "video"),
        "texts": sum(1 for p in packs if p["kind"] == "text"),
        "packs": packs,
    }
    man_path = OUT_DIR / "manifest.json"
    man_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(
        json.dumps(
            {
                "ok": True,
                "manifest": str(man_path),
                "videos": manifest["videos"],
                "texts": manifest["texts"],
                "titles": [p["title"][:70] for p in packs],
                "angles": [p.get("angle") for p in packs],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
