#!/usr/bin/env python3
"""Asif Ali LinkedIn market reel: caption scenes + user music only. NO voiceover."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1080, 1920
FPS = 30
TARGET_SECONDS = 32.0
FONT_DIR = ROOT / "assets" / "linkedin" / "fonts"
BG_DIR = ROOT / "assets" / "linkedin" / "bg"

# User-provided music only — never synthesize speech / never add VO.
MUSIC_CANDIDATES = [
    ROOT / "assets" / "channel-music-instrumental.wav",
    ROOT / "assets" / "channel-music.mp3",
]

# Charcoal desk + chart green (not Blue Brief navy, not purple)
INK = (10, 12, 14)
INK_SOFT = (18, 22, 26)
PAPER = (244, 241, 234)
MUTED = (168, 172, 178)
GREEN = (62, 207, 142)
AMBER = (232, 176, 74)


def pick_music() -> Path:
    bed = next((p for p in MUSIC_CANDIDATES if p.exists() and p.stat().st_size > 0), None)
    if bed is None:
        raise SystemExit("Missing user music at assets/channel-music-instrumental.wav or channel-music.mp3")
    return bed


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    path = FONT_DIR / name
    if not path.exists():
        path = Path(f"/usr/share/fonts/truetype/macos/PublicSans-Bold.ttf")
    return ImageFont.truetype(str(path), size)


def wrap(draw: ImageDraw.ImageDraw, text: str, f, max_w: int) -> list[str]:
    words = text.split()
    lines, cur = [], []
    for w in words:
        trial = (" ".join(cur + [w])).strip()
        bbox = draw.textbbox((0, 0), trial, font=f)
        if bbox[2] - bbox[0] <= max_w or not cur:
            cur.append(w)
        else:
            lines.append(" ".join(cur))
            cur = [w]
    if cur:
        lines.append(" ".join(cur))
    return lines


def load_bg(name: str) -> Image.Image:
    path = BG_DIR / name
    if not path.exists():
        candidates = sorted(BG_DIR.glob("*.jpg"))
        if not candidates:
            im = Image.new("RGB", (W, H), INK)
            return im
        path = candidates[0]
    im = Image.open(path).convert("RGB")
    scale = max(W / im.width, H / im.height)
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)
    left = (im.width - W) // 2
    top = (im.height - H) // 2
    im = im.crop((left, top, left + W, top + H))
    im = ImageEnhance.Color(im).enhance(0.35)
    im = ImageEnhance.Contrast(im).enhance(1.2)
    im = ImageEnhance.Brightness(im).enhance(0.55)
    wash = Image.new("RGB", (W, H), INK)
    im = Image.blend(im, wash, 0.62)
    return im


def compose_frame(
    bg_name: str,
    hook: str,
    body: str,
    metric: str | None = None,
    *,
    preview_badge: bool = False,
) -> Image.Image:
    base = load_bg(bg_name).convert("RGBA")
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # Atmospheric panels — not cards: soft full-width washes
    d.rectangle((0, 0, W, int(H * 0.18)), fill=(*INK, 150))
    d.rectangle((0, int(H * 0.28), W, int(H * 0.82)), fill=(*INK_SOFT, 170))
    d.rectangle((0, int(H * 0.88), W, H), fill=(*INK, 180))

    # Accent bar (chart green)
    d.rectangle((72, int(H * 0.28), 84, int(H * 0.82)), fill=(*GREEN, 255))

    img = Image.alpha_composite(base, overlay)
    # slight blur edge atmosphere
    blur_band = img.crop((0, 0, W, 120)).filter(ImageFilter.GaussianBlur(2))
    img.paste(blur_band, (0, 0))
    draw = ImageDraw.Draw(img)

    brand_f = font("IBMPlexSans-Medium.ttf", 30)
    brand = "ASIF ALI  ·  MARKET TAKE"
    bw = draw.textbbox((0, 0), brand, font=brand_f)
    draw.text(((W - (bw[2] - bw[0])) / 2, 78), brand, font=brand_f, fill=(*MUTED, 255))

    y = int(H * 0.34)
    if metric:
        metric_f = font("IBMPlexMono-Bold.ttf", 96)
        lines = wrap(draw, metric, metric_f, W - 200)
        while len(lines) > 2 and metric_f.size > 64:
            metric_f = font("IBMPlexMono-Bold.ttf", metric_f.size - 4)
            lines = wrap(draw, metric, metric_f, W - 200)
        for line in lines:
            bbox = draw.textbbox((0, 0), line, font=metric_f)
            draw.text((120, y), line, font=metric_f, fill=(*GREEN, 255))
            y += (bbox[3] - bbox[1]) + 10
        y += 28

    hook_f = font("IBMPlexSans-Bold.ttf", 58)
    hook_lines = wrap(draw, hook, hook_f, W - 220)
    while len(hook_lines) > 4 and hook_f.size > 40:
        hook_f = font("IBMPlexSans-Bold.ttf", hook_f.size - 2)
        hook_lines = wrap(draw, hook, hook_f, W - 220)
    for line in hook_lines:
        bbox = draw.textbbox((0, 0), line, font=hook_f)
        draw.text((120, y), line, font=hook_f, fill=(*PAPER, 255))
        y += (bbox[3] - bbox[1]) + 12

    if body:
        y += 24
        body_f = font("IBMPlexSans-Regular.ttf", 36)
        body_lines = wrap(draw, body, body_f, W - 220)
        while len(body_lines) > 5 and body_f.size > 28:
            body_f = font("IBMPlexSans-Regular.ttf", body_f.size - 2)
            body_lines = wrap(draw, body, body_f, W - 220)
        for line in body_lines:
            bbox = draw.textbbox((0, 0), line, font=body_f)
            draw.text((120, y), line, font=body_f, fill=(*MUTED, 255))
            y += (bbox[3] - bbox[1]) + 10

    # Bottom rule
    draw.rectangle((120, H - 160, W - 120, H - 154), fill=(*GREEN, 255))
    if preview_badge:
        # Approval-only watermark — never used on live posts.
        foot_f = font("IBMPlexSans-Medium.ttf", 28)
        foot = "music only  ·  no voiceover"
        fb = draw.textbbox((0, 0), foot, font=foot_f)
        draw.text(((W - (fb[2] - fb[0])) / 2, H - 120), foot, font=foot_f, fill=(*MUTED, 255))
    return img.convert("RGB")


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=nw=1:nk=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def render(topic: dict, out_mp4: Path, *, preview_badge: bool = False):
    """Scene captions + user music. Absolutely no TTS / VO track."""
    out_dir = out_mp4.parent / f"_work_{topic['id']}"
    out_dir.mkdir(parents=True, exist_ok=True)

    scenes = topic["scenes"]
    n = len(scenes)
    sec_each = TARGET_SECONDS / n
    frames = []
    concat_lines = []
    for i, scene in enumerate(scenes):
        bg = scene.get("bg") or ["desk", "charts", "city", "board", "nyc"][i % 5]
        frame = compose_frame(
            bg,
            scene["hook"],
            scene.get("body", ""),
            scene.get("metric"),
            preview_badge=preview_badge,
        )
        png = out_dir / f"scene{i}.png"
        frame.save(png, optimize=True)
        frames.append(png)
        concat_lines.append(f"file '{png.name}'")
        concat_lines.append(f"duration {sec_each:.3f}")
    # last frame repeat for concat demuxer
    concat_lines.append(f"file '{frames[-1].name}'")
    concat_path = out_dir / "concat.txt"
    concat_path.write_text("\n".join(concat_lines) + "\n")

    silent = out_dir / "silent.mp4"
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0",
            "-i", str(concat_path.resolve()),
            "-vf", f"fps={FPS},format=yuv420p",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
            "-pix_fmt", "yuv420p", "-an",
            "-t", f"{TARGET_SECONDS:.2f}",
            str(silent.resolve()),
        ],
        cwd=str(out_dir.resolve()),
    )

    music = pick_music()
    music_dur = probe_duration(music)
    # Loop / trim music to video length; soft fade; never mix speech.
    mixed = out_mp4
    fade = min(1.5, TARGET_SECONDS / 6)
    af = f"volume=0.85,afade=t=in:st=0:d=0.4,afade=t=out:st={TARGET_SECONDS - fade}:d={fade}"
    if music_dur + 0.05 < TARGET_SECONDS:
        # loop short bed
        subprocess.check_call(
            [
                "ffmpeg", "-y",
                "-i", str(silent),
                "-stream_loop", "-1", "-i", str(music),
                "-t", f"{TARGET_SECONDS:.2f}",
                "-c:v", "copy",
                "-af", af,
                "-c:a", "aac", "-b:a", "192k",
                "-shortest",
                str(mixed),
            ]
        )
    else:
        subprocess.check_call(
            [
                "ffmpeg", "-y",
                "-i", str(silent),
                "-i", str(music),
                "-t", f"{TARGET_SECONDS:.2f}",
                "-c:v", "copy",
                "-af", af,
                "-c:a", "aac", "-b:a", "192k",
                "-shortest",
                str(mixed),
            ]
        )

    meta = {
        "id": topic["id"],
        "file": str(mixed),
        "duration": TARGET_SECONDS,
        "music": str(music),
        "voiceover": False,
        "caption": topic.get("caption", ""),
        "hashtags": topic.get("hashtags", []),
        "scenes": scenes,
        "topicTitle": topic.get("title", ""),
    }
    meta_path = mixed.with_suffix(".json")
    meta_path.write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps({"ok": True, "file": str(mixed), "meta": str(meta_path), "music": str(music), "voiceover": False}))


SAMPLE = {
    "id": "li-coreweave-2026-11-11",
    "title": "CoreWeave reignites the AI trade",
    "caption": (
        "CoreWeave just popped ~13–17% premarket after a Q3 beat and a clearer path to "
        "adjusted profitability in 1H 2028.\n\n"
        "Revenue printed $3.66B (+168% YoY). Full-year outlook hiked to roughly $13–$13.3B. "
        "Nasdaq futures jumped ~1.9% as the AI trade woke back up — even while the 10-year "
        "yield flirted with 5% and December Fed hike odds hardened after hot CPI.\n\n"
        "My read: the market is not forgiving AI debt theater. It is rewarding proof that "
        "compute demand can service the leverage. That is the filter I use on every neocloud "
        "and GPU landlord story now.\n\n"
        "I have run payroll through rate regimes like this. Liquidity is a strategy, not a vibe.\n\n"
        "#markets #AI #Founders #interestRates"
    ),
    "hashtags": ["#markets", "#AI", "#Founders", "#interestRates"],
    "scenes": [
        {
            "bg": "charts",
            "metric": "+13–17%",
            "hook": "CoreWeave just reignited the AI trade",
            "body": "Premarket pop after the Q3 print",
        },
        {
            "bg": "desk",
            "metric": "$3.66B",
            "hook": "Revenue +168% year over year",
            "body": "Beat expectations. Raised the full-year guide.",
        },
        {
            "bg": "board",
            "metric": "1H 2028",
            "hook": "Adjusted profit path finally on the calendar",
            "body": "Debt-funded expansion only works if demand pays the note.",
        },
        {
            "bg": "city",
            "metric": "NQ +1.9%",
            "hook": "Futures bid while yields flirt with 5%",
            "body": "Hot CPI. December hike odds hardened. AI still led.",
        },
        {
            "bg": "nyc",
            "metric": None,
            "hook": "My take: prove the cash can service the leverage",
            "body": "I filter every GPU landlord story the same way now.",
        },
        {
            "bg": "desk",
            "metric": None,
            "hook": "Liquidity is a strategy — not a vibe",
            "body": "Founders: run the same filter on your own burn.",
        },
    ],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic-json", help="Path to topic JSON; defaults to built-in CoreWeave sample")
    ap.add_argument("--out", default=str(ROOT / "out" / "linkedin" / "sample-coreweave.mp4"))
    ap.add_argument(
        "--preview-badge",
        action="store_true",
        help="Burn 'music only · no voiceover' watermark (approval samples only)",
    )
    args = ap.parse_args()

    if args.topic_json:
        topic = json.loads(Path(args.topic_json).read_text())
    else:
        topic = SAMPLE

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # also dump sample caption beside output for approval
    (out.parent / f"{topic['id']}-caption.txt").write_text(topic.get("caption", ""))
    render(topic, out, preview_badge=args.preview_badge)


if __name__ == "__main__":
    main()
