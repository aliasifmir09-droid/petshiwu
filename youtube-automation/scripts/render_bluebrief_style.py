#!/usr/bin/env python3
"""Render a The Blue Brief news Short: navy tint, white captions, channel music only (no VO)."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1080, 1920
FPS = 30
MAX_SECONDS = 40.0  # hard cap — never publish Blue Brief longer than this
TARGET_SECONDS = 15.0  # default Short length (well under the 40s ceiling)
FONT_BOLD = "/usr/share/fonts/truetype/macos/Inter-Bold.ttf"
FONT_MED = "/usr/share/fonts/truetype/macos/Inter-Medium.ttf"
# Instrumental-only beds (never use source exports that still contain speech)
MUSIC_CANDIDATES = [
    ROOT / "assets" / "channel-music-instrumental.wav",
    ROOT / "assets" / "channel-music.mp3",
    ROOT / "assets" / "bluebrief" / "news-bed.mp3",
    ROOT / "assets" / "bluebrief" / "news-bed.wav",
]
BG_DIR = ROOT / "assets" / "bluebrief"


def pick_music() -> Path:
    bed = next((p for p in MUSIC_CANDIDATES if p.exists()), None)
    if bed is None:
        raise SystemExit("Missing channel music: place file at assets/channel-music.mp3")
    return bed


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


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
        path = next(BG_DIR.glob("nyc*.jpg"))
    im = Image.open(path).convert("RGB")
    scale = max(W / im.width, H / im.height)
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)
    left = (im.width - W) // 2
    top = (im.height - H) // 2
    im = im.crop((left, top, left + W, top + H))
    im = ImageEnhance.Color(im).enhance(0.15)
    im = ImageEnhance.Contrast(im).enhance(1.15)
    blue = Image.new("RGB", (W, H), (8, 28, 72))
    im = Image.blend(im, blue, 0.55)
    return im


def compose_frame(bg_name: str, brand: str, caption: str) -> Image.Image:
    base = load_bg(bg_name).convert("RGBA")
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    d.rectangle((0, 0, W, int(H * 0.22)), fill=(4, 16, 48, 140))
    d.rectangle((0, int(H * 0.35), W, int(H * 0.78)), fill=(4, 16, 48, 120))
    img = Image.alpha_composite(base, overlay)
    draw = ImageDraw.Draw(img)

    brand_f = font(FONT_MED, 34)
    bw = draw.textbbox((0, 0), brand, font=brand_f)
    draw.text(((W - (bw[2] - bw[0])) / 2, 84), brand, font=brand_f, fill=(255, 255, 255, 255))

    cap_f = font(FONT_BOLD, 54)
    lines = wrap(draw, caption, cap_f, W - 140)
    while len(lines) > 7 and cap_f.size > 36:
        cap_f = font(FONT_BOLD, cap_f.size - 4)
        lines = wrap(draw, caption, cap_f, W - 140)

    y = int(H * 0.40)
    for line in lines:
        bbox = draw.textbbox((0, 0), line, font=cap_f)
        tw = bbox[2] - bbox[0]
        draw.text(((W - tw) / 2, y), line, font=cap_f, fill=(255, 255, 255, 255))
        y += (bbox[3] - bbox[1]) + 14

    draw.rectangle((W // 2 - 90, y + 18, W // 2 + 90, y + 24), fill=(120, 190, 255, 255))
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


def render(topic: dict, out_mp4: Path):
    """Text captions + channel music only. No voiceover. Hard max 40 seconds."""
    out_dir = out_mp4.parent / f"_work_{topic['id']}"
    if out_dir.exists():
        for p in out_dir.glob("*"):
            if p.is_file():
                p.unlink()
    out_dir.mkdir(parents=True, exist_ok=True)

    caps = topic.get("captions") or topic.get("voiceLines") or [topic["youtubeTitle"]]
    bg = topic.get("background", "nyc1.jpg")
    brand = topic.get("brand", "THE BLUE BRIEF")

    # Keep Shorts snappy and always under the 40s hard ceiling
    n_caps = min(4, max(1, len(caps)))
    end_hold = 2.0
    body = max(8.0, min(TARGET_SECONDS, MAX_SECONDS - 0.5) - end_hold)
    per = body / n_caps

    frames = []
    for i, cap in enumerate(caps[:n_caps]):
        im = compose_frame(bg, brand, cap)
        path = out_dir / f"frame{i}.png"
        im.save(path)
        frames.append((path.resolve(), per))
    end = compose_frame(bg, brand, "Follow for the next update.")
    end_path = (out_dir / "frame_end.png").resolve()
    end.save(end_path)
    frames.append((end_path, end_hold))

    dur_total = sum(d for _, d in frames)
    if dur_total > MAX_SECONDS:
        scale = (MAX_SECONDS - 0.25) / dur_total
        frames = [(p, max(0.8, d * scale)) for p, d in frames]
        dur_total = sum(d for _, d in frames)
    dur_total = min(dur_total, MAX_SECONDS)

    lst = out_dir / "concat.txt"
    with lst.open("w") as f:
        for path, dur in frames:
            f.write(f"file '{path}'\n")
            f.write(f"duration {dur:.3f}\n")
        f.write(f"file '{frames[-1][0]}'\n")

    silent = out_dir / "silent.mp4"
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
            "-vf", f"fps={FPS},format=yuv420p",
            "-t", f"{dur_total:.3f}",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18",
            str(silent),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    music = pick_music()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    # Hard ffmpeg trim — never emit >40s even if music/source is longer
    subprocess.check_call(
        [
            "ffmpeg", "-y",
            "-i", str(silent),
            "-stream_loop", "-1", "-i", str(music),
            "-map", "0:v", "-map", "1:a",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-t", f"{min(dur_total, MAX_SECONDS):.3f}",
            str(out_mp4),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    final_dur = probe_duration(out_mp4)
    if final_dur > MAX_SECONDS + 0.05:
        trimmed = out_dir / "trimmed40.mp4"
        subprocess.check_call(
            [
                "ffmpeg", "-y", "-i", str(out_mp4),
                "-t", str(MAX_SECONDS),
                "-c", "copy",
                str(trimmed),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        trimmed.replace(out_mp4)
        final_dur = probe_duration(out_mp4)
    if final_dur > MAX_SECONDS + 0.05:
        raise SystemExit(f"Blue Brief duration {final_dur:.2f}s exceeds {MAX_SECONDS}s hard cap")
    # stash duration for meta
    topic["_renderedDuration"] = round(final_dur, 3)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic", required=True, help="topic id from bluebrief-latest.json")
    ap.add_argument("--latest", default=str(ROOT / "content" / "bluebrief-latest.json"))
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    data = json.loads(Path(args.latest).read_text())
    topics = data["topics"] if isinstance(data, dict) else data
    topic = next((t for t in topics if t["id"] == args.topic), None)
    if not topic:
        raise SystemExit(f"topic not found: {args.topic}")
    out = Path(args.out) if args.out else ROOT / "out" / "bluebrief" / f"{topic['id']}.mp4"
    render(topic, out)
    meta = {
        "id": topic["id"],
        "storyId": topic.get("storyId"),
        "file": str(out),
        "youtubeTitle": topic["youtubeTitle"],
        "description": topic["description"],
        "tags": topic["tags"],
        "audio": "channel-music-only",
        "durationSec": topic.get("_renderedDuration"),
        "maxSeconds": MAX_SECONDS,
    }
    out.with_suffix(".json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
