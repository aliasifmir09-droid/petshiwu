#!/usr/bin/env python3
"""Render a Petshiwu Short in the bananas-15s kinetic style (<=15s, 1080x1920)."""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import wave
from pathlib import Path

from gtts import gTTS
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1080, 1920
FPS = 30

COLORS = {
    "yellow": (255, 196, 0),
    "cream": (255, 247, 236),
    "red": (196, 32, 36),
    "navy": (11, 31, 74),
    "green": (16, 122, 64),
    "white": (255, 250, 244),
    "ink": (16, 35, 63),
}

FONT_BOLD = "/usr/share/fonts/truetype/macos/Inter-Bold.ttf"
FONT_SEMI = "/usr/share/fonts/truetype/macos/Inter-SemiBold.ttf"
FONT_MED = "/usr/share/fonts/truetype/macos/Inter-Medium.ttf"
LOGO = Path("/agent/repos/petshiwu/frontend/public/logo-square.png")


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def fit_text(draw: ImageDraw.ImageDraw, text: str, path: str, max_size: int, max_w: int) -> ImageFont.FreeTypeFont:
    size = max_size
    while size > 36:
        f = font(path, size)
        bbox = draw.textbbox((0, 0), text, font=f)
        if bbox[2] - bbox[0] <= max_w:
            return f
        size -= 4
    return font(path, 36)


def rounded(draw: ImageDraw.ImageDraw, xy, fill, radius=28):
    draw.rounded_rectangle(xy, radius=radius, fill=fill)


def soft_circle(img: Image.Image, color, alpha=28):
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    cx, cy = W // 2, int(H * 0.55)
    d.ellipse((cx - 520, cy - 520, cx + 520, cy + 520), fill=(*color, alpha))
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def draw_pill(draw, text, x, y, bg, fg, f):
    pad_x, pad_y = 28, 14
    bbox = draw.textbbox((0, 0), text, font=f)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    rounded(draw, (x, y, x + tw + pad_x * 2, y + th + pad_y * 2), bg, radius=999)
    draw.text((x + pad_x, y + pad_y - 2), text, font=f, fill=fg)


def draw_stars(draw, y, color=(255, 196, 0)):
    for i, x in enumerate((280, 540, 800)):
        draw.ellipse((x - 90, y - 90, x + 90, y + 90), fill=color)
        # simple star-ish by overlapping polygons
        cx, cy = x, y
        pts = []
        for k in range(5):
            a = -math.pi / 2 + k * 2 * math.pi / 5
            pts.append((cx + 38 * math.cos(a), cy + 38 * math.sin(a)))
            a2 = a + math.pi / 5
            pts.append((cx + 16 * math.cos(a2), cy + 16 * math.sin(a2)))
        draw.polygon(pts, fill=(180, 120, 0) if color[0] > 200 else (30, 60, 120))


def draw_warning(draw, y):
    cx = W // 2
    draw.ellipse((cx - 160, y - 160, cx + 160, y + 160), fill=(255, 255, 255))
    tri = [(cx, y - 95), (cx - 105, y + 85), (cx + 105, y + 85)]
    draw.polygon(tri, fill=(196, 32, 36))
    draw.rectangle((cx - 12, y - 45, cx + 12, y + 25), fill=(255, 255, 255))
    draw.ellipse((cx - 14, y + 40, cx + 14, y + 68), fill=(255, 255, 255))


def draw_banana(draw, y):
    # smile-shaped banana
    cx = W // 2
    body = [(cx - 260, y - 40), (cx - 40, y + 160), (cx + 220, y + 40), (cx + 40, y - 150)]
    draw.ellipse((cx - 280, y - 180, cx + 260, y + 180), outline=(90, 50, 10), width=0)
    # filled arc approximation
    draw.pieslice((cx - 300, y - 220, cx + 220, y + 200), 20, 200, fill=(255, 210, 40), outline=(90, 50, 10), width=8)
    draw.ellipse((cx - 290, y - 40, cx - 220, y + 30), fill=(120, 70, 20))
    draw.ellipse((cx + 150, y - 120, cx + 210, y - 55), fill=(120, 70, 20))


def draw_ban(draw, y):
    cx = W // 2
    draw.ellipse((cx - 150, y - 150, cx + 150, y + 150), outline=(255, 255, 255), width=18)
    draw.line((cx - 105, y + 105, cx + 105, y - 105), fill=(255, 255, 255), width=18)
    draw_banana(draw, y)


def draw_grass(draw, y):
    cx = W // 2
    draw.ellipse((cx - 160, y - 160, cx + 160, y + 160), fill=(255, 255, 255))
    for i, dx in enumerate((-70, -35, 0, 35, 70)):
        tip = (cx + dx, y - 90 + (i % 2) * 10)
        base_l = (cx + dx - 18, y + 70)
        base_r = (cx + dx + 18, y + 70)
        draw.polygon([tip, base_l, base_r], fill=(34, 139, 70))


def draw_berry(draw, y):
    cx = W // 2
    draw.ellipse((cx - 160, y - 160, cx + 160, y + 160), fill=(255, 255, 255))
    for dx, dy in ((-50, -20), (50, -20), (0, 40), (-70, 50), (70, 50)):
        draw.ellipse((cx + dx - 35, y + dy - 35, cx + dx + 35, y + dy + 35), fill=(40, 70, 180))


def draw_melon(draw, y):
    cx = W // 2
    draw.ellipse((cx - 160, y - 160, cx + 160, y + 160), fill=(255, 255, 255))
    draw.pieslice((cx - 120, y - 100, cx + 120, y + 140), 200, 340, fill=(255, 90, 110))
    draw.arc((cx - 120, y - 100, cx + 120, y + 140), 200, 340, fill=(40, 140, 70), width=16)


GRAPHICS = {
    "stars": draw_stars,
    "warning": draw_warning,
    "banana": draw_banana,
    "ban": draw_ban,
    "grass": draw_grass,
    "berry": draw_berry,
    "melon": draw_melon,
}


def load_logo() -> Image.Image | None:
    if not LOGO.exists():
        return None
    im = Image.open(LOGO).convert("RGBA").resize((420, 420), Image.Resampling.LANCZOS)
    # key near-blue background
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a > 0 and b > 120 and b >= r and b >= g and abs(r - g) < 40:
                px[x, y] = (r, g, b, 0)
    return im


def compose_scene(scene: dict, logo: Image.Image | None) -> Image.Image:
    if scene.get("endCard"):
        img = Image.new("RGB", (W, H), COLORS["navy"])
        img = soft_circle(img, (255, 196, 0), 18)
        draw = ImageDraw.Draw(img)
        if logo is not None:
            img.paste(logo, ((W - logo.width) // 2, 520), logo)
        f1 = font(FONT_SEMI, 48)
        f2 = font(FONT_BOLD, 56)
        f3 = font(FONT_MED, 40)
        draw.text((W // 2, 1080), "Save this for the next snack.", font=f1, fill=COLORS["white"], anchor="mm")
        draw.text((W // 2, 1180), "petshiwu.com", font=f2, fill=COLORS["yellow"], anchor="mm")
        draw.text((W // 2, 1280), "Same-day delivery in NYC", font=f3, fill=COLORS["white"], anchor="mm")
        return img

    bg_name = scene.get("bg", "yellow")
    bg = COLORS[bg_name]
    img = Image.new("RGB", (W, H), bg)
    glow = (255, 255, 255) if bg_name in ("red", "navy") else (255, 220, 80)
    img = soft_circle(img, glow, 22 if bg_name == "yellow" else 16)
    draw = ImageDraw.Draw(img)

    ink = COLORS["white"] if bg_name in ("red", "navy") else COLORS["ink"]
    pill = scene.get("pill", "PETSHIWU")
    tone = scene.get("pillTone")
    if tone == "green":
        pbg, pfg = COLORS["green"], COLORS["white"]
    elif tone == "white":
        pbg, pfg = COLORS["white"], COLORS["ink"]
    elif tone == "yellow":
        pbg, pfg = COLORS["yellow"], COLORS["ink"]
    elif bg_name == "yellow":
        pbg, pfg = COLORS["navy"], COLORS["white"]
    else:
        pbg, pfg = COLORS["navy"], COLORS["white"]

    draw_pill(draw, pill, 70, 90, pbg, pfg, font(FONT_BOLD, 34))

    headline = scene.get("headline", "")
    lines = headline.split("\n")
    y = 260
    for i, line in enumerate(lines):
        size = 150 if len(lines) == 1 and len(line) <= 6 else (110 if len(line) < 10 else 84)
        f = fit_text(draw, line, FONT_BOLD, size, W - 140)
        draw.text((70, y), line, font=f, fill=ink)
        bbox = draw.textbbox((70, y), line, font=f)
        y = bbox[3] + (18 if i < len(lines) - 1 else 36)

    if scene.get("sub"):
        fsub = fit_text(draw, scene["sub"], FONT_SEMI, 48, W - 140)
        draw.text((70, y), scene["sub"], font=fsub, fill=ink)
        y = draw.textbbox((70, y), scene["sub"], font=fsub)[3] + 24

    if scene.get("detail"):
        fdet = fit_text(draw, scene["detail"], FONT_MED, 36, W - 140)
        draw.text((70, y), scene["detail"], font=fdet, fill=ink)

    g = scene.get("graphic")
    if g in GRAPHICS:
        if g == "stars":
            GRAPHICS[g](draw, 1500, COLORS["yellow"] if bg_name != "yellow" else (255, 230, 80))
        else:
            GRAPHICS[g](draw, 1500)

    return img


def make_voice(lines: list[str], out_dir: Path) -> tuple[Path, list[float]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    wavs = []
    durs = []
    for i, line in enumerate(lines):
        mp3 = out_dir / f"line{i}.mp3"
        wav = out_dir / f"line{i}.wav"
        gTTS(line, lang="en", tld="us").save(str(mp3))
        subprocess.check_call(
            ["ffmpeg", "-y", "-i", str(mp3), "-ar", "44100", "-ac", "2", str(wav)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(str(wav), "rb") as w:
            durs.append(w.getnframes() / float(w.getframerate()))
        wavs.append(wav)

    # Build 15s stereo buffer
    total = 15.0
    gap = 0.18
    # lead-in
    t = 0.25
    timeline = []
    for wav, dur in zip(wavs, durs):
        timeline.append((t, wav, dur))
        t += dur + gap
    # if overflow, compress gaps
    if t > total - 2.4:
        scale = (total - 2.6 - 0.25) / max(0.1, (t - 0.25))
        t = 0.25
        timeline = []
        for wav, dur in zip(wavs, durs):
            timeline.append((t, wav, dur))
            t += (dur + gap) * scale

    frames = int(44100 * total)
    buf = bytearray(frames * 2 * 2)  # stereo 16-bit
    for start, wav, dur in timeline:
        with wave.open(str(wav), "rb") as w:
            data = w.readframes(w.getnframes())
        start_i = int(start * 44100) * 4
        end_i = min(len(buf), start_i + len(data))
        buf[start_i:end_i] = data[: end_i - start_i]

    mix = out_dir / "voice15.wav"
    with wave.open(str(mix), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(44100)
        w.writeframes(bytes(buf))

    # scene durations: 4 voice scenes + end card
    scene_durs = []
    for i, (_, _, dur) in enumerate(timeline):
        next_start = timeline[i + 1][0] if i + 1 < len(timeline) else (total - 2.6)
        scene_durs.append(max(1.8, next_start - timeline[i][0]))
    # normalize first 4 to leave ~2.6 for end
    while len(scene_durs) < 4:
        scene_durs.append(2.5)
    scene_durs = scene_durs[:4]
    s = sum(scene_durs)
    target = total - 2.6
    scene_durs = [d * target / s for d in scene_durs]
    scene_durs.append(2.6)
    return mix, scene_durs


def render(topic: dict, out_mp4: Path):
    out_dir = out_mp4.parent / f"_work_{topic['id']}"
    if out_dir.exists():
        for p in out_dir.glob("*"):
            p.unlink()
    out_dir.mkdir(parents=True, exist_ok=True)

    voice, scene_durs = make_voice(topic["voiceLines"], out_dir)
    logo = load_logo()
    scenes = topic["scenes"]
    assert len(scenes) >= 5

    # Write scene images
    scene_imgs = []
    for i, sc in enumerate(scenes[:5]):
        im = compose_scene(sc, logo)
        path = out_dir / f"scene{i}.png"
        im.save(path)
        scene_imgs.append(path)

    # Build concat list with durations + white flash
    list_path = out_dir / "concat.txt"
    flash = out_dir / "flash.png"
    Image.new("RGB", (W, H), (255, 255, 255)).save(flash)
    with list_path.open("w") as f:
        for i, (img, dur) in enumerate(zip(scene_imgs, scene_durs)):
            hold = max(0.5, dur - 0.08)
            f.write(f"file '{img}'\n")
            f.write(f"duration {hold:.3f}\n")
            if i < len(scene_imgs) - 1:
                f.write(f"file '{flash}'\n")
                f.write("duration 0.06\n")
        f.write(f"file '{scene_imgs[-1]}'\n")

    silent = out_dir / "video_silent.mp4"
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_path),
            "-vf",
            f"fps={FPS},format=yuv420p",
            "-t",
            "15",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            str(silent),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    # Mix VO + channel music bed under dialogue
    bed_candidates = [
        ROOT / "assets" / "channel-bed.mp3",
        ROOT / "assets" / "channel-bed-loud.wav",
        ROOT / "assets" / "channel-bed.wav",
    ]
    bed = next((p for p in bed_candidates if p.exists()), None)
    audio = voice
    if bed is not None:
        mixed = out_dir / "voice_plus_bed.wav"
        subprocess.check_call(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(voice),
                "-stream_loop",
                "-1",
                "-i",
                str(bed),
                "-filter_complex",
                "[0:a]volume=1.0[v];[1:a]volume=0.28[m];[v][m]amix=inputs=2:duration=first:dropout_transition=0[a]",
                "-map",
                "[a]",
                "-t",
                "15",
                str(mixed),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        audio = mixed

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(silent),
            "-i",
            str(audio),
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            "-t",
            "15",
            str(out_mp4),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def pick_topic(topics: list[dict], topic_id: str | None, date: str | None) -> dict:
    if topic_id:
        for t in topics:
            if t["id"] == topic_id:
                return t
        raise SystemExit(f"Unknown topic id: {topic_id}")
    if date:
        for t in topics:
            if t.get("date") == date:
                return t
    # first unused by date order
    return topics[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic", default=None)
    ap.add_argument("--date", default=None)
    ap.add_argument("--all-topics", default=str(ROOT / "content" / "topics.json"))
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    topics = json.loads(Path(args.all_topics).read_text())
    topic = pick_topic(topics, args.topic, args.date)
    out = Path(args.out) if args.out else ROOT / "out" / f"{topic['id']}-15s.mp4"
    render(topic, out)
    meta = {
        "id": topic["id"],
        "file": str(out),
        "youtubeTitle": topic["youtubeTitle"],
        "description": topic["description"],
        "tags": topic["tags"],
    }
    meta_path = out.with_suffix(".json")
    meta_path.write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
