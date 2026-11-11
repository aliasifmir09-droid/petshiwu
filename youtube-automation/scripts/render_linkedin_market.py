#!/usr/bin/env python3
"""Asif Ali LinkedIn market reel: cinematic caption scenes + user music only. NO voiceover."""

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

INK = (8, 10, 12)
PAPER = (252, 250, 246)
MUTED = (210, 214, 220)
GREEN = (46, 229, 157)
AMBER = (255, 196, 86)
DEFAULT_BGS = ["floor", "tickers", "nycnight", "wallst", "candles", "screens"]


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


def vertical_gradient(size: tuple[int, int], top_a: int, bottom_a: int, color=INK) -> Image.Image:
    w, h = size
    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(grad)
    for y in range(h):
        t = y / max(h - 1, 1)
        a = int(top_a + (bottom_a - top_a) * t)
        draw.line([(0, y), (w, y)], fill=(*color, a))
    return grad


def load_bg(name: str) -> Image.Image:
    path = BG_DIR / f"{name}.jpg"
    if not path.exists():
        candidates = sorted(BG_DIR.glob("*.jpg"))
        path = candidates[hash(name) % len(candidates)] if candidates else None
    if path is None:
        return Image.new("RGB", (W, H), INK)

    im = Image.open(path).convert("RGB")
    scale = max(W / im.width, H / im.height) * 1.08  # slight overscan for zoom feel
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)
    left = (im.width - W) // 2
    top = (im.height - H) // 2
    im = im.crop((left, top, left + W, top + H))
    # Keep photography vivid — mild grade, not crushed black
    im = ImageEnhance.Color(im).enhance(1.25)
    im = ImageEnhance.Contrast(im).enhance(1.22)
    im = ImageEnhance.Brightness(im).enhance(1.02)
    return im


def draw_text_shadow(draw, xy, text, font_, fill, shadow=(0, 0, 0, 180), blur_pad=2):
    x, y = xy
    for dx, dy in ((0, 2), (0, 3), (1, 3)):
        draw.text((x + dx, y + dy), text, font=font_, fill=shadow)
    draw.text((x, y), text, font=font_, fill=fill)


def compose_frame(
    bg_name: str,
    hook: str,
    body: str,
    metric: str | None = None,
    *,
    scene_i: int = 0,
    scene_n: int = 1,
) -> Image.Image:
    base = load_bg(bg_name).convert("RGBA")

    # Soft top/bottom cinematic gradients for readability (photo stays visible)
    top_grad = vertical_gradient((W, int(H * 0.28)), 150, 0)
    bottom_grad = vertical_gradient((W, int(H * 0.55)), 0, 210)
    top_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    top_layer.paste(top_grad, (0, 0))
    bottom_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bottom_layer.paste(bottom_grad, (0, H - bottom_grad.height))
    img = Image.alpha_composite(base, top_layer)
    img = Image.alpha_composite(img, bottom_layer)

    # Left accent glow strip
    accent = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ad = ImageDraw.Draw(accent)
    ad.rectangle((0, int(H * 0.30), 14, int(H * 0.78)), fill=(*GREEN, 255))
    # soft bloom next to accent
    bloom = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bloom)
    bd.rectangle((14, int(H * 0.30), 70, int(H * 0.78)), fill=(*GREEN, 40))
    bloom = bloom.filter(ImageFilter.GaussianBlur(18))
    img = Image.alpha_composite(img, bloom)
    img = Image.alpha_composite(img, accent)

    draw = ImageDraw.Draw(img)

    # Brand
    brand_f = font("IBMPlexSans-SemiBold.ttf", 32)
    brand = "ASIF ALI"
    series_f = font("IBMPlexSans-Medium.ttf", 26)
    series = "MARKET TAKE"
    bw = draw.textbbox((0, 0), brand, font=brand_f)
    draw_text_shadow(draw, ((W - (bw[2] - bw[0])) / 2, 70), brand, brand_f, (*PAPER, 255))
    sw = draw.textbbox((0, 0), series, font=series_f)
    draw.text(((W - (sw[2] - sw[0])) / 2, 118), series, font=series_f, fill=(*GREEN, 255))
    # thin green underline under series
    mid = W // 2
    draw.rectangle((mid - 54, 156, mid + 54, 160), fill=(*GREEN, 255))

    y = int(H * 0.36)
    x = 56

    if metric:
        metric_f = font("IBMPlexMono-Bold.ttf", 118)
        lines = wrap(draw, metric, metric_f, W - 120)
        while len(lines) > 2 and metric_f.size > 72:
            metric_f = font("IBMPlexMono-Bold.ttf", metric_f.size - 4)
            lines = wrap(draw, metric, metric_f, W - 120)
        for line in lines:
            bbox = draw.textbbox((0, 0), line, font=metric_f)
            # soft green halo under metric
            halo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            hd = ImageDraw.Draw(halo)
            hd.text((x, y), line, font=metric_f, fill=(*GREEN, 90))
            halo = halo.filter(ImageFilter.GaussianBlur(10))
            img = Image.alpha_composite(img, halo)
            draw = ImageDraw.Draw(img)
            draw_text_shadow(draw, (x, y), line, metric_f, (*GREEN, 255), shadow=(0, 0, 0, 220))
            y += (bbox[3] - bbox[1]) + 8
        y += 22

    hook_f = font("IBMPlexSans-Bold.ttf", 60)
    hook_lines = wrap(draw, hook, hook_f, W - 120)
    while len(hook_lines) > 4 and hook_f.size > 42:
        hook_f = font("IBMPlexSans-Bold.ttf", hook_f.size - 2)
        hook_lines = wrap(draw, hook, hook_f, W - 120)
    for line in hook_lines:
        bbox = draw.textbbox((0, 0), line, font=hook_f)
        draw_text_shadow(draw, (x, y), line, hook_f, (*PAPER, 255), shadow=(0, 0, 0, 210))
        y += (bbox[3] - bbox[1]) + 12

    if body:
        y += 28
        body_f = font("IBMPlexSans-Regular.ttf", 38)
        body_lines = wrap(draw, body, body_f, W - 120)
        while len(body_lines) > 4 and body_f.size > 30:
            body_f = font("IBMPlexSans-Regular.ttf", body_f.size - 2)
            body_lines = wrap(draw, body, body_f, W - 120)
        for line in body_lines:
            bbox = draw.textbbox((0, 0), line, font=body_f)
            draw_text_shadow(draw, (x, y), line, body_f, (*MUTED, 255), shadow=(0, 0, 0, 180))
            y += (bbox[3] - bbox[1]) + 10

    # Scene progress dots only — no watermark / no VO mention
    dot_y = H - 110
    gap = 28
    total_w = (scene_n - 1) * gap
    start_x = (W - total_w) // 2
    for i in range(scene_n):
        r = 7 if i == scene_i else 5
        fill = (*GREEN, 255) if i == scene_i else (255, 255, 255, 90)
        cx = start_x + i * gap
        draw.ellipse((cx - r, dot_y - r, cx + r, dot_y + r), fill=fill)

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
    """Scene captions + user music. Absolutely no TTS / VO track. No watermark text."""
    out_dir = out_mp4.parent / f"_work_{topic['id']}"
    out_dir.mkdir(parents=True, exist_ok=True)

    scenes = topic["scenes"]
    n = len(scenes)
    sec_each = TARGET_SECONDS / n
    frames = []
    concat_lines = []
    for i, scene in enumerate(scenes):
        bg = scene.get("bg") or DEFAULT_BGS[i % len(DEFAULT_BGS)]
        frame = compose_frame(
            bg,
            scene["hook"],
            scene.get("body", ""),
            scene.get("metric"),
            scene_i=i,
            scene_n=n,
        )
        png = out_dir / f"scene{i}.png"
        frame.save(png, optimize=True)
        frames.append(png)
        concat_lines.append(f"file '{png.name}'")
        concat_lines.append(f"duration {sec_each:.3f}")
    concat_lines.append(f"file '{frames[-1].name}'")
    concat_path = out_dir / "concat.txt"
    concat_path.write_text("\n".join(concat_lines) + "\n")

    silent = out_dir / "silent.mp4"
    # Gentle Ken Burns zoom across each still for motion presence
    zoom_filter = (
        f"fps={FPS},scale=1200:2133,zoompan=z='min(zoom+0.0008,1.08)':"
        f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={W}x{H}:fps={FPS},"
        f"format=yuv420p"
    )
    # zoompan on concat is fiddly — use simpler subtle scale pulse via minterpolate-free approach:
    # render stills then apply slow zoom per scene with xfade-less concat of zoompan clips.
    scene_clips = []
    frames_per = max(1, int(sec_each * FPS))
    for i, png in enumerate(frames):
        clip = out_dir / f"clip{i}.mp4"
        # Slow zoom in on each photo
        vf = (
            f"scale=1300:2311,zoompan=z='min(1.0+0.0012*on,{1.12})':"
            f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames_per}:"
            f"s={W}x{H}:fps={FPS},format=yuv420p"
        )
        subprocess.check_call(
            [
                "ffmpeg", "-y", "-loop", "1", "-i", str(png.resolve()),
                "-vf", vf,
                "-t", f"{sec_each:.3f}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                "-pix_fmt", "yuv420p", "-an",
                str(clip.resolve()),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        scene_clips.append(clip)

    list_path = out_dir / "clips.txt"
    list_path.write_text("".join(f"file '{c.name}'\n" for c in scene_clips))
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0",
            "-i", str(list_path.resolve()),
            "-c", "copy",
            "-t", f"{TARGET_SECONDS:.2f}",
            str(silent.resolve()),
        ],
        cwd=str(out_dir.resolve()),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    _ = zoom_filter  # reserved / documented intent

    music = pick_music()
    music_dur = probe_duration(music)
    fade = min(1.5, TARGET_SECONDS / 6)
    af = f"volume=0.88,afade=t=in:st=0:d=0.35,afade=t=out:st={TARGET_SECONDS - fade}:d={fade}"
    cmd = [
        "ffmpeg", "-y",
        "-i", str(silent),
    ]
    if music_dur + 0.05 < TARGET_SECONDS:
        cmd += ["-stream_loop", "-1", "-i", str(music)]
    else:
        cmd += ["-i", str(music)]
    cmd += [
        "-t", f"{TARGET_SECONDS:.2f}",
        "-c:v", "copy",
        "-af", af,
        "-c:a", "aac", "-b:a", "192k",
        "-shortest",
        str(out_mp4),
    ]
    subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    meta = {
        "id": topic["id"],
        "file": str(out_mp4),
        "duration": TARGET_SECONDS,
        "music": str(music),
        "voiceover": False,
        "caption": topic.get("caption", ""),
        "hashtags": topic.get("hashtags", []),
        "scenes": scenes,
        "topicTitle": topic.get("title", ""),
    }
    out_mp4.with_suffix(".json").write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps({"ok": True, "file": str(out_mp4), "music": str(music), "voiceover": False}))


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
            "bg": "floor",
            "metric": "+13–17%",
            "hook": "CoreWeave just reignited the AI trade",
            "body": "Premarket pop after the Q3 print",
        },
        {
            "bg": "tickers",
            "metric": "$3.66B",
            "hook": "Revenue +168% year over year",
            "body": "Beat expectations. Raised the full-year guide.",
        },
        {
            "bg": "nycnight",
            "metric": "1H 2028",
            "hook": "Adjusted profit path finally on the calendar",
            "body": "Debt-funded expansion only works if demand pays the note.",
        },
        {
            "bg": "wallst",
            "metric": "NQ +1.9%",
            "hook": "Futures bid while yields flirt with 5%",
            "body": "Hot CPI. December hike odds hardened. AI still led.",
        },
        {
            "bg": "candles",
            "metric": None,
            "hook": "My take: prove the cash can service the leverage",
            "body": "I filter every GPU landlord story the same way now.",
        },
        {
            "bg": "screens",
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
    args = ap.parse_args()

    topic = json.loads(Path(args.topic_json).read_text()) if args.topic_json else SAMPLE
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    (out.parent / f"{topic['id']}-caption.txt").write_text(topic.get("caption", ""))
    render(topic, out)


if __name__ == "__main__":
    main()
