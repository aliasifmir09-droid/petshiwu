#!/usr/bin/env python3
"""Asif Ali LinkedIn Market Take — premium editorial reel. Music only. No VO. No watermark."""

from __future__ import annotations

import argparse
import json
import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1080, 1920
FPS = 30
TARGET_SECONDS = 30.0
FONT_DIR = ROOT / "assets" / "linkedin" / "fonts"
BG_DIR = ROOT / "assets" / "linkedin" / "bg"

MUSIC_CANDIDATES = [
    ROOT / "assets" / "channel-music-instrumental.wav",
    ROOT / "assets" / "channel-music.mp3",
]

# Deep ink + chart green + warm paper (editorial, not neon-template)
INK = (6, 8, 10)
PAPER = (250, 248, 243)
SOFT = (198, 204, 212)
GREEN = (52, 220, 148)
AMBER = (242, 186, 74)


def pick_music() -> Path:
    bed = next((p for p in MUSIC_CANDIDATES if p.exists() and p.stat().st_size > 0), None)
    if bed is None:
        raise SystemExit("Missing user music at assets/channel-music-instrumental.wav or channel-music.mp3")
    return bed


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    path = FONT_DIR / name
    if not path.exists():
        path = Path("/usr/share/fonts/truetype/macos/PublicSans-Bold.ttf")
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
    path = BG_DIR / f"{name}.jpg"
    if not path.exists():
        cands = sorted(BG_DIR.glob("*.jpg"))
        path = cands[hash(name) % len(cands)] if cands else None
    if path is None:
        return Image.new("RGB", (W, H), INK)
    im = Image.open(path).convert("RGB")
    scale = max(W / im.width, H / im.height) * 1.12
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)
    left = (im.width - W) // 2
    top = max(0, (im.height - H) // 3)  # bias toward skyline upper third
    im = im.crop((left, top, left + W, top + H))
    im = ImageEnhance.Color(im).enhance(1.2)
    im = ImageEnhance.Contrast(im).enhance(1.15)
    im = ImageEnhance.Brightness(im).enhance(0.95)
    return im


def paint_gradient(img: Image.Image, y0: int, y1: int, a0: int, a1: int, color=INK):
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    for y in range(y0, y1):
        t = (y - y0) / max(y1 - y0, 1)
        a = int(a0 + (a1 - a0) * t)
        d.line([(0, y), (W, y)], fill=(*color, a))
    return Image.alpha_composite(img.convert("RGBA"), overlay)


def draw_sparkline(draw: ImageDraw.ImageDraw, box, seed: int, color=GREEN, up=True):
    """Abstract ascending/descending sparkline — texture without busy stock UI."""
    x0, y0, x1, y1 = box
    pts = []
    n = 18
    for i in range(n):
        t = i / (n - 1)
        wave = math.sin(t * 6.2 + seed) * 0.12
        trend = t if up else (1 - t)
        y = y1 - (y1 - y0) * (0.2 + 0.7 * trend + wave)
        x = x0 + (x1 - x0) * t
        pts.append((x, y))
    # glow
    for width, alpha in ((10, 40), (5, 90), (2, 255)):
        draw.line(pts, fill=(*color, alpha), width=width)


def shadow_text(draw, xy, text, fnt, fill, strong=False):
    x, y = xy
    shadow = (0, 0, 0, 210 if strong else 160)
    for dx, dy in ((0, 2), (1, 3), (0, 4)):
        draw.text((x + dx, y + dy), text, font=fnt, fill=shadow)
    draw.text((x, y), text, font=fnt, fill=fill)


def compose_frame(scene: dict, index: int, total: int) -> Image.Image:
    layout = scene.get("layout", "metric")  # metric | statement | closer
    bg = load_bg(scene["bg"]).convert("RGBA")

    # Cinematic letterbox washes — photo stays the star, mid stays readable
    img = paint_gradient(bg, 0, int(H * 0.26), 160, 0)
    img = paint_gradient(img, int(H * 0.34), int(H * 0.62), 0, 110)
    img = paint_gradient(img, int(H * 0.50), H, 40, 240)

    # Soft vignette
    vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    vd.ellipse((-120, int(H * 0.15), W + 120, int(H * 0.95)), fill=(0, 0, 0, 0))
    vig = vig.filter(ImageFilter.GaussianBlur(1))
    # edge darken via another gradient left/right
    side = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(side)
    for x in range(0, 90):
        a = int(90 * (1 - x / 90))
        sd.line([(x, 0), (x, H)], fill=(0, 0, 0, a))
        sd.line([(W - 1 - x, 0), (W - 1 - x, H)], fill=(0, 0, 0, a))
    img = Image.alpha_composite(img, side)

    draw = ImageDraw.Draw(img)

    # Brand — small, editorial, top-left (not floating template header)
    brand_f = font("IBMPlexSans-SemiBold.ttf", 28)
    series_f = font("IBMPlexSans-Medium.ttf", 24)
    shadow_text(draw, (56, 64), "ASIF ALI", brand_f, (*PAPER, 255))
    draw.text((56, 104), "MARKET TAKE", font=series_f, fill=(*GREEN, 255))
    draw.rectangle((56, 140, 210, 143), fill=(*GREEN, 255))

    # Abstract sparkline for metric layouts (adds motion cue without clutter)
    accent = GREEN if scene.get("tone", "up") == "up" else AMBER
    if layout == "metric":
        draw_sparkline(draw, (56, int(H * 0.20), W - 56, int(H * 0.34)), seed=index * 3, color=accent, up=True)

    y = int(H * 0.40) if layout != "closer" else int(H * 0.42)
    x = 56
    max_w = W - 112

    metric = scene.get("metric")
    if metric and layout == "metric":
        mf = font("IBMPlexMono-Bold.ttf", 148)
        lines = wrap(draw, metric, mf, max_w)
        while len(lines) > 1 and mf.size > 96:
            mf = font("IBMPlexMono-Bold.ttf", mf.size - 4)
            lines = wrap(draw, metric, mf, max_w)
        # soft glow plate behind metric
        plate = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        pd = ImageDraw.Draw(plate)
        for line in lines:
            bb = draw.textbbox((x, y), line, font=mf)
            pd.rectangle((bb[0] - 20, bb[1] - 10, bb[2] + 20, bb[3] + 16), fill=(0, 0, 0, 70))
        plate = plate.filter(ImageFilter.GaussianBlur(8))
        img = Image.alpha_composite(img, plate)
        draw = ImageDraw.Draw(img)
        for line in lines:
            bb = draw.textbbox((0, 0), line, font=mf)
            shadow_text(draw, (x, y), line, mf, (*accent, 255), strong=True)
            y += (bb[3] - bb[1]) + 6
        y += 18

    hook = scene["hook"]
    hook_size = 64 if layout == "metric" else (72 if layout == "statement" else 68)
    hf = font("IBMPlexSans-Bold.ttf", hook_size)
    hlines = wrap(draw, hook, hf, max_w)
    while len(hlines) > 4 and hf.size > 44:
        hf = font("IBMPlexSans-Bold.ttf", hf.size - 2)
        hlines = wrap(draw, hook, hf, max_w)

    if layout == "statement":
        # Accent quote bar
        draw.rectangle((56, y, 68, y + len(hlines) * (hf.size + 18)), fill=(*accent, 255))
        x = 88
        max_w = W - 144

    for line in hlines:
        bb = draw.textbbox((0, 0), line, font=hf)
        shadow_text(draw, (x, y), line, hf, (*PAPER, 255), strong=True)
        y += (bb[3] - bb[1]) + 10

    body = scene.get("body") or ""
    if body:
        y += 26
        bf = font("IBMPlexSans-Regular.ttf", 36)
        blines = wrap(draw, body, bf, max_w if layout != "statement" else W - 144)
        while len(blines) > 3 and bf.size > 28:
            bf = font("IBMPlexSans-Regular.ttf", bf.size - 2)
            blines = wrap(draw, body, bf, max_w if layout != "statement" else W - 144)
        for line in blines:
            bb = draw.textbbox((0, 0), line, font=bf)
            shadow_text(draw, (x, y), line, bf, (*SOFT, 255))
            y += (bb[3] - bb[1]) + 8

    if layout == "closer":
        # Signature line
        draw.rectangle((56, H - 210, 220, H - 206), fill=(*AMBER, 255))
        sig = font("IBMPlexSans-Medium.ttf", 28)
        draw.text((56, H - 190), "Founder read", font=sig, fill=(*AMBER, 255))

    # Slim bottom progress — thin bar, not carousel dots
    progress = (index + 1) / total
    draw.rectangle((0, H - 8, W, H), fill=(255, 255, 255, 40))
    draw.rectangle((0, H - 8, int(W * progress), H), fill=(*accent, 255))

    return img.convert("RGB")


def probe_duration(path: Path) -> float:
    return float(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
            text=True,
        ).strip()
    )


def render(topic: dict, out_mp4: Path):
    out_dir = out_mp4.parent / f"_work_{topic['id']}"
    out_dir.mkdir(parents=True, exist_ok=True)

    scenes = topic["scenes"]
    n = len(scenes)
    sec_each = TARGET_SECONDS / n
    frames = []
    for i, scene in enumerate(scenes):
        frame = compose_frame(scene, i, n)
        png = out_dir / f"scene{i}.png"
        frame.save(png, optimize=True)
        frames.append(png)

    # Ken Burns per scene + short crossfade chain
    clips = []
    frames_per = max(1, int(sec_each * FPS))
    for i, png in enumerate(frames):
        clip = out_dir / f"clip{i}.mp4"
        # alternate zoom in / drift for variety
        if i % 2 == 0:
            zexpr = f"min(1.0+0.0015*on,{1.14})"
        else:
            zexpr = f"max(1.14-0.0015*on,1.0)"
        vf = (
            f"scale=1400:2489,zoompan=z='{zexpr}':"
            f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames_per}:"
            f"s={W}x{H}:fps={FPS},format=yuv420p"
        )
        subprocess.check_call(
            [
                "ffmpeg", "-y", "-loop", "1", "-i", str(png.resolve()),
                "-vf", vf, "-t", f"{sec_each:.3f}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
                "-pix_fmt", "yuv420p", "-an", str(clip.resolve()),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        clips.append(clip)

    # Crossfade concat
    if len(clips) == 1:
        silent = out_dir / "silent.mp4"
        clips[0].replace(silent) if False else subprocess.check_call(["cp", str(clips[0]), str(out_dir / "silent.mp4")])
        silent = out_dir / "silent.mp4"
    else:
        fade = 0.35
        # Build filter_complex xfade chain
        inputs = []
        for c in clips:
            inputs += ["-i", str(c)]
        filt_parts = []
        # offset accumulates
        prev = "[0:v]"
        offset = sec_each - fade
        for i in range(1, len(clips)):
            out_label = f"[v{i}]"
            filt_parts.append(
                f"{prev}[{i}:v]xfade=transition=fade:duration={fade}:offset={offset:.3f}{out_label}"
            )
            prev = out_label
            offset += sec_each - fade
        filt = ";".join(filt_parts)
        silent = out_dir / "silent.mp4"
        subprocess.check_call(
            [
                "ffmpeg", "-y", *inputs,
                "-filter_complex", filt,
                "-map", prev,
                "-t", f"{TARGET_SECONDS:.2f}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
                "-pix_fmt", "yuv420p",
                str(silent),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    music = pick_music()
    fade_a = min(1.2, TARGET_SECONDS / 6)
    af = f"volume=0.9,afade=t=in:st=0:d=0.3,afade=t=out:st={TARGET_SECONDS - fade_a}:d={fade_a}"
    cmd = ["ffmpeg", "-y", "-i", str(silent)]
    if probe_duration(music) + 0.05 < TARGET_SECONDS:
        cmd += ["-stream_loop", "-1", "-i", str(music)]
    else:
        cmd += ["-i", str(music)]
    cmd += [
        "-t", f"{TARGET_SECONDS:.2f}", "-c:v", "copy", "-af", af,
        "-c:a", "aac", "-b:a", "192k", "-shortest", str(out_mp4),
    ]
    subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    meta = {
        "id": topic["id"],
        "file": str(out_mp4),
        "duration": TARGET_SECONDS,
        "music": str(music),
        "voiceover": False,
        "caption": topic.get("caption", ""),
        "scenes": scenes,
        "topicTitle": topic.get("title", ""),
    }
    out_mp4.with_suffix(".json").write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps({"ok": True, "file": str(out_mp4), "music": str(music), "voiceover": False, "design": "v3-editorial"}))


SAMPLE = {
    "id": "li-coreweave-v3",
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
    "scenes": [
        {
            "bg": "manhattan",
            "layout": "metric",
            "tone": "up",
            "metric": "+13–17%",
            "hook": "CoreWeave reignited the AI trade",
            "body": "Premarket. Q3 beat.",
        },
        {
            "bg": "tower",
            "layout": "metric",
            "tone": "up",
            "metric": "$3.66B",
            "hook": "Revenue up 168% YoY",
            "body": "Guide raised to $13–$13.3B.",
        },
        {
            "bg": "rain",
            "layout": "metric",
            "tone": "up",
            "metric": "1H ’28",
            "hook": "Profit path is finally dated",
            "body": "Demand must service the debt.",
        },
        {
            "bg": "bridge",
            "layout": "metric",
            "tone": "up",
            "metric": "NQ +1.9%",
            "hook": "Futures bid. Yields near 5%.",
            "body": "Hot CPI. AI still led.",
        },
        {
            "bg": "lobby",
            "layout": "statement",
            "tone": "amber",
            "hook": "Prove the cash can service the leverage.",
            "body": "That’s my filter on every GPU landlord now.",
        },
        {
            "bg": "wallst",
            "layout": "closer",
            "tone": "amber",
            "hook": "Liquidity is a strategy — not a vibe.",
            "body": "Run the same filter on your own burn.",
        },
    ],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic-json")
    ap.add_argument("--out", default=str(ROOT / "out" / "linkedin" / "sample-coreweave-v3.mp4"))
    args = ap.parse_args()
    topic = json.loads(Path(args.topic_json).read_text()) if args.topic_json else SAMPLE
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    (out.parent / f"{topic['id']}-caption.txt").write_text(topic.get("caption", ""))
    render(topic, out)


if __name__ == "__main__":
    main()
