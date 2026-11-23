#!/usr/bin/env python3
"""Generate harsh-analyst LinkedIn text + video packs from latest market topics.

Videos are caption+music only. Never generate voiceover / TTS scripts.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LATEST = ROOT / "content" / "linkedin" / "market-latest.json"
POSTED = ROOT / "content" / "linkedin" / "posted.json"
OUT_DIR = ROOT / "content" / "linkedin" / "queue"
BGS = ["manhattan", "tower", "rain", "bridge", "lobby", "wallst"]

# Hard rule: no VO fields ever written into packs.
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


def harsh_take(title: str, summary: str) -> dict:
    """Spicy founder/analyst opinion — blunt, not cheerleading."""
    t = title.lower()
    metric = extract_metric(title, summary) or "MOVE"

    if "coreweave" in t:
        return {
            "angle": "debt_vs_demand",
            "metric": metric if metric != "MOVE" else "+13%",
            "hook": "CoreWeave pop doesn’t absolve the debt",
            "body": "Demand must service the leverage. Or this bounce dies.",
            "caption": (
                f"{title}\n\n"
                "The bounce is real. The balance sheet still isn’t cute.\n\n"
                "CoreWeave can print growth and still get punished if the market decides "
                "AI infrastructure is just leveraged hope with GPUs attached. "
                "A premarket pop is not a refinance. Profitability in 2028 is a promise, not cash.\n\n"
                "Harsh take: if compute demand can’t clearly service the debt stack, "
                "this is a dead-cat with a press release.\n\n"
                "I don’t buy narratives. I buy proof the cash covers the note.\n\n"
                "#markets #AI #Founders #debt"
            ),
            "scenes": [
                {"bg": BGS[0], "layout": "metric", "tone": "up", "metric": metric if metric != "MOVE" else "+13%", "hook": "CoreWeave bounced hard", "body": "Q3 beat. Guide up."},
                {"bg": BGS[1], "layout": "metric", "tone": "up", "metric": "$3.66B", "hook": "Revenue +168% YoY", "body": "Growth isn’t the argument anymore."},
                {"bg": BGS[2], "layout": "metric", "tone": "amber", "metric": "1H ’28", "hook": "Profit path is still a date", "body": "Not a cash flow."},
                {"bg": BGS[3], "layout": "statement", "tone": "amber", "hook": "A pop doesn’t refinance the debt.", "body": "Markets forgive growth. They don’t forgive bad leverage forever."},
                {"bg": BGS[4], "layout": "statement", "tone": "amber", "hook": "Prove compute can service the note.", "body": "Otherwise this is narrative, not underwriting."},
                {"bg": BGS[5], "layout": "closer", "tone": "amber", "hook": "I don’t buy AI vibes. I buy coverage.", "body": "Harsh, but payroll doesn’t run on vibes."},
            ],
        }

    if "nvidia" in t or "jensen" in t or "huang" in t:
        return {
            "angle": "governance_risk",
            "metric": metric if metric != "MOVE" else "+5%",
            "hook": "Nvidia bounce doesn’t erase governance risk",
            "body": "Markets can reprice. Boards can’t unsee this.",
            "caption": (
                f"{title}\n\n"
                "A 5% bounce after torching hundreds of billions is not absolution.\n\n"
                "If your CEO drama can erase ~$430B in two sessions, you do not have a "
                "“narrative issue.” You have a key-person / governance risk trading at a "
                "megacap multiple.\n\n"
                "Harsh take: chip demand can be perfect and the stock still deserves a "
                "discount until the board investigation is boring again.\n\n"
                "Founders: your company is not your personality cult.\n\n"
                "#markets #Nvidia #governance #AI"
            ),
            "scenes": [
                {"bg": BGS[0], "layout": "metric", "tone": "up", "metric": metric if metric != "MOVE" else "+5%", "hook": "Nvidia bounced", "body": "After a two-day wipeout."},
                {"bg": BGS[1], "layout": "metric", "tone": "amber", "metric": "$430B", "hook": "That much value vanished first", "body": "Governance risk has a price."},
                {"bg": BGS[2], "layout": "statement", "tone": "amber", "hook": "A bounce is not a clean bill of health.", "body": "Boards investigate. Markets just shrug until they don’t."},
                {"bg": BGS[3], "layout": "statement", "tone": "amber", "hook": "Key-person risk at megacap scale is expensive.", "body": "Chip demand won’t hedge that away."},
                {"bg": BGS[4], "layout": "closer", "tone": "amber", "hook": "Your company is not a personality cult.", "body": "Founders: build systems that survive you."},
            ],
        }

    if "fed" in t or "inflation" in t or "cpi" in t or "rate" in t or "waller" in t:
        return {
            "angle": "rates",
            "metric": metric if metric != "MOVE" else "50bp?",
            "hook": "Hot CPI. Hawk talk. Stop trading fairy tales.",
            "body": "Liquidity is policy. Hope is not a hedge.",
            "caption": (
                f"{title}\n\n"
                "Hot prints. Hawkish Fed speak. December hike basically locked.\n\n"
                "Wall Street still wants an AI melt-up while the 10-year flirts with danger "
                "and officials float 50bp talk. That is not a soft landing playlist.\n\n"
                "Harsh take: if your model needs cuts to work, you don’t have a business — "
                "you have a duration bet wearing an operating company costume.\n\n"
                "I have run payroll through regimes like this. Cash beats narrative.\n\n"
                "#markets #Fed #inflation #Founders"
            ),
            "scenes": [
                {"bg": BGS[2], "layout": "metric", "tone": "amber", "metric": metric if metric != "MOVE" else "CPI HOT", "hook": "Inflation didn’t behave", "body": "December hike odds hardened."},
                {"bg": BGS[3], "layout": "metric", "tone": "amber", "metric": "50bp?", "hook": "Waller put a bigger hike on the table", "body": "Credibility talk is code for pain."},
                {"bg": BGS[0], "layout": "statement", "tone": "amber", "hook": "If your model needs cuts, you don’t have a business.", "body": "You have a duration bet."},
                {"bg": BGS[5], "layout": "closer", "tone": "amber", "hook": "Cash beats narrative.", "body": "Always has in rate storms."},
            ],
        }

    # Generic harsh market take
    short = title if len(title) < 90 else title[:87] + "…"
    return {
        "angle": "generic",
        "metric": metric,
        "hook": short,
        "body": "Numbers first. Excuses later.",
        "caption": (
            f"{title}\n\n"
            f"{summary[:220]}\n\n"
            "Harsh take: most of this tape is still people confusing a bounce with a thesis. "
            "If the cash flows don’t harden, the story dies on schedule.\n\n"
            "I care about coverage, not applause.\n\n"
            "#markets #Founders #analyst"
        ),
        "scenes": [
            {"bg": BGS[0], "layout": "metric", "tone": "up", "metric": metric or "NOW", "hook": short, "body": "Latest tape."},
            {"bg": BGS[1], "layout": "statement", "tone": "amber", "hook": "A bounce is not a thesis.", "body": "Cash flows decide who survives."},
            {"bg": BGS[4], "layout": "statement", "tone": "amber", "hook": "Stop confusing volume with validation.", "body": "Underwrite the ugly parts first."},
            {"bg": BGS[5], "layout": "closer", "tone": "amber", "hook": "I care about coverage, not applause.", "body": "Founder filter stays the same."},
        ],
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
    posted = load_posted()
    unused = [t for t in topics if t["id"] not in posted and not t.get("_fail")]
    if not unused:
        unused = topics[:]  # allow refresh same day only if empty — still unique pack ids

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    packs = []
    # Interleave: video, text, video, text...
    need = []
    v_left, t_left = args.videos, args.texts
    # Prefer distinct topics
    for i, topic in enumerate(unused):
        if v_left == 0 and t_left == 0:
            break
        kind = "video" if (v_left > 0 and (t_left == 0 or i % 2 == 0)) else "text"
        if kind == "video" and v_left == 0:
            kind = "text"
        if kind == "text" and t_left == 0:
            kind = "video"
        take = harsh_take(topic["title"], topic.get("summary") or "")
        pack_id = f"{kind}-{topic['id']}-{int(time.time())}-{i}"
        pack = {
            "packId": pack_id,
            "kind": kind,
            "topicId": topic["id"],
            "title": topic["title"],
            "source": topic.get("source"),
            "url": topic.get("url"),
            "caption": take["caption"],
            "voiceover": False,  # ALWAYS false — music only on videos
            "musicOnly": True,
            "scenes": take["scenes"] if kind == "video" else [],
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        if kind == "video":
            # topic json for renderer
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
        "videos": sum(1 for p in packs if p["kind"] == "video"),
        "texts": sum(1 for p in packs if p["kind"] == "text"),
        "packs": packs,
    }
    man_path = OUT_DIR / "manifest.json"
    man_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps({"ok": True, "manifest": str(man_path), "videos": manifest["videos"], "texts": manifest["texts"], "titles": [p["title"][:70] for p in packs]}, indent=2))


if __name__ == "__main__":
    main()
