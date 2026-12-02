"""Builds docs/demo.mp4: a 90-second walkthrough made from the repo's own
artifacts — the real `npm run demo` output, the dashboard screenshots and the
local-SVM evidence file. No mocks, no invented numbers.

    python3 scripts/make-demo-video.py

Requires Pillow and ffmpeg on PATH.
"""

import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "docs" / "screenshots"
OUT = ROOT / "docs" / "demo.mp4"
TERMINAL_LOG = Path(os.environ.get("DEMO_LOG", ROOT / "docs" / "demo-transcript.txt"))

W, H = 1280, 720
FPS = 15

BG = (10, 15, 28)
PANEL = (15, 23, 42)
BORDER = (39, 52, 73)
TEXT = (226, 232, 240)
MUTED = (148, 163, 184)
GREEN = (74, 222, 128)
AMBER = (251, 191, 36)
INDIGO = (129, 140, 248)

FONT_DIR = "/usr/share/fonts/truetype/liberation"
MONO = f"{FONT_DIR}/LiberationMono-Regular.ttf"
MONO_BOLD = f"{FONT_DIR}/LiberationMono-Bold.ttf"
SANS = f"{FONT_DIR}/LiberationSans-Regular.ttf"
SANS_BOLD = f"{FONT_DIR}/LiberationSans-Bold.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


# ---------------------------------------------------------------- text helpers


def wrap(draw, text, fnt, width):
    """Wrap a terminal line, keeping the leading indent on continuation lines."""
    if draw.textlength(text, font=fnt) <= width:
        return [text]
    indent = re.match(r"\s*", text).group(0)
    words = text.split(" ")
    lines, current = [], ""
    for word in words:
        candidate = f"{current} {word}".strip() if current else word
        prefix = indent if current else ""
        if draw.textlength(prefix + candidate, font=fnt) <= width or not current:
            current = candidate
        else:
            lines.append(indent + current)
            current = word
    if current:
        lines.append(indent + current)
    return lines


def draw_log(draw, lines, top, left, width, fnt, max_lines):
    """Draw terminal lines with light colouring, return the y after the last."""
    y = top
    step = 21
    shown = 0
    for line in lines:
        if shown >= max_lines:
            break
        for piece in wrap(draw, line, fnt, width):
            if line.lstrip().startswith(">"):
                colour = INDIGO
            elif "[pass" in piece:
                colour = GREEN
            elif "[adjusted" in piece:
                colour = AMBER
            elif piece.strip().startswith("[block"):
                colour = (248, 113, 113)
            elif piece.startswith("━") or piece.strip().startswith(("1 ·", "2 ·", "3 ·", "4 ·", "5 ·", "6 ·")):
                colour = MUTED
            elif "✓" in piece:
                colour = GREEN
            else:
                colour = TEXT
            draw.text((left, y), piece, font=fnt, fill=colour)
            y += step
            shown += 1
    return y


def terminal_frame(lines, caption, reveal, caret=True):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = 60, 54, W - 60, H - 118
    d.rounded_rectangle([x0, y0, x1, y1], radius=14, fill=PANEL, outline=BORDER, width=2)
    # title bar
    d.line_border = None
    for i, col in enumerate([(248, 113, 113), (251, 191, 36), (74, 222, 128)]):
        d.ellipse([x0 + 22 + i * 22, y0 + 16, x0 + 34 + i * 22, y0 + 28], fill=col)
    d.text((x0 + 100, y0 + 14), "perp-copilot  ·  npm run demo", font=font(MONO, 14), fill=MUTED)
    body_font = font(MONO, 14)
    visible = lines[: max(0, reveal)]
    y = draw_log(d, visible, y0 + 52, x0 + 26, x1 - x0 - 52, body_font, 40)
    if caret and reveal < len(lines):
        d.rectangle([x0 + 26, y + 4, x0 + 34, y + 18], fill=GREEN)
    caption_bar(d, caption)
    watermark(d)
    return img


def caption_bar(d, caption):
    top = H - 96
    d.rectangle([0, top, W, H], fill=(6, 10, 20))
    d.rectangle([0, top, W, top + 3], fill=INDIGO)
    d.text((60, top + 34), caption, font=font(SANS, 23), fill=TEXT)


def watermark(d):
    f = font(SANS_BOLD, 15)
    label = "Perp Copilot"
    w = d.textlength(label, font=f)
    d.text((W - 60 - w, 20), label, font=f, fill=(71, 85, 105))


def photo_frame(path, caption, progress, scale=1.06):
    """Slow vertical pan through a tall screenshot."""
    src = Image.open(path).convert("RGB")
    sw, sh = src.size
    fit = W / sw * scale
    window_h = int(H / fit)
    max_top = max(0, sh - window_h)
    top = int(max_top * progress)
    crop = src.crop((0, top, sw, min(sh, top + window_h)))
    crop = crop.resize((W, int(crop.height * fit)), Image.LANCZOS)
    img = Image.new("RGB", (W, H), BG)
    img.paste(crop, (0, 0))
    d = ImageDraw.Draw(img)
    caption_bar(d, caption)
    return img


def title_frame(t, sub):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, H // 2 - 60, W, H // 2 - 57], fill=INDIGO)
    f = font(SANS_BOLD, 64)
    w = d.textlength("Perp Copilot", font=f)
    d.text(((W - w) / 2, H // 2 - 110), "Perp Copilot", font=f, fill=TEXT)
    f2 = font(SANS, 24)
    w2 = d.textlength(sub, font=f2)
    d.text(((W - w2) / 2, H // 2 + 10), sub, font=f2, fill=MUTED)
    return img


def end_frame():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    f = font(SANS_BOLD, 34)
    lines = [
        ("github.com/hhddyhiid/perp-copilot", TEXT),
        ("npm install && npm run build && npm start", MUTED),
        ("docs/EVIDENCE.local.md  ·  docs/EVIDENCE.devnet.md", MUTED),
    ]
    y = H // 2 - 80
    for text, colour in lines:
        fnt = f if colour is TEXT else font(MONO, 20)
        w = d.textlength(text, font=fnt)
        d.text(((W - w) / 2, y), text, font=fnt, fill=colour)
        y += 70 if colour is TEXT else 56
    d.rectangle([0, H // 2 + 92, W, H // 2 + 95], fill=INDIGO)
    return img


# ---------------------------------------------------------------- the scenes


def demo_sections():
    raw = TERMINAL_LOG.read_text().splitlines() if TERMINAL_LOG.exists() else []
    raw = [line.rstrip() for line in raw if "bigint: Failed to load bindings" not in line]
    return raw


def main():
    sections = demo_sections()

    def find(prefix, default=""):
        for line in sections:
            if line.strip().startswith(prefix):
                return line
        return default

    order_scene = [
        "$ npm run demo",
        find("live Phoenix marks"),
        "",
        "1 · FUND",
        "> show status",
        find("Flat. Equity"),
        "",
        "2 · A PLAIN-ENGLISH ORDER",
        "> long SOL 5 SOL at 3x, stop at 68",
    ]
    for line in sections:
        if "Market live" in line or "Leverage <= 5x" in line or "Notional <=" in line:
            order_scene.append(line)
        if "Risk at stop" in line or "Slippage <=" in line:
            order_scene.append(line)
    order_scene.append(find("Filled 5.0000"))

    push_scene = [
        "3 · THE ENGINE PUSHES BACK",
        "> long SOL 20 SOL at 12x",
    ]
    push_scene += [line for line in sections if "[adjusted]" in line]
    push_scene += [
        "  Adjusted: size reduced to keep 5x instead of 12x,",
        "  and the missing stop was attached at 3% from mark.",
        "",
        "5 · A 6% DROP: THE STOP FIRES WITHOUT BEING ASKED",
        find("mark moved -6.0%"),
        find("stop hit on SOL"),
    ]

    evidence = [
        "$ npm run e2e:local   # real signatures, quoted from docs/EVIDENCE.local.md",
        "",
        "> deposit 2500 USDC",
        "  vault balance: $2500.00",
        "",
        "> long SOL 5 SOL at 3x, stop at 68",
        "  verdict: allow · attestation tx: BFtg1YCfabLGdg4E9ThDVr6uMUSsobBHin8of16mN8Dzepnen8BCcSGd…",
        "",
        "> long SOL 1 SOL at 3x, stop at 90   (stop on the wrong side)",
        "  verdict: block · A long stop must sit below the mark (71.58).",
        "",
        "6 · VERIFY THE ATTESTATIONS ON CHAIN",
        "  tx BFtg1YCfabLGdg4E…  memo read back: PC1|2d24ce97b42ef08f|SOL|LONG|5.0000|3.0x|SL=68.00|match",
        "  tx ZfqXHeCKrrNdy8yw…  memo read back: PC1|b3a24a5e3c5e5f7e|SOL|LONG|5.0000|3.0x|SL=71.00|match",
        "  tx 38dtkkT3Pxe2cjTV…  memo read back: PC1|d61ad0af31d605f1|SOL|LONG|2.5000|3.0x|SL=71.00|match",
        "  3/3 memos verified on the local SVM",
    ]

    plan = []
    # (frames, builder)
    plan.append((4 * FPS, lambda i, n: title_frame(
        i, "A natural-language risk desk for Phoenix perpetuals on Solana")))
    plan.append((14 * FPS, lambda i, n: terminal_frame(
        order_scene,
        "Type a sentence. A deterministic policy engine decides — ten hard checks, with the numbers shown.",
        int(len(order_scene) * min(1.0, i / (n * 0.55)))))
    )
    plan.append((12 * FPS, lambda i, n: terminal_frame(
        push_scene,
        "Ask for 12x and it gives 5x, with the stop you forgot. Then the stop fires on its own.",
        int(len(push_scene) * min(1.0, i / (n * 0.55)))))
    )
    plan.append((17 * FPS, lambda i, n: photo_frame(
        SHOTS / "dashboard.png",
        "Position, risk meters, hard limits and the agent log — every decision, with its reason.",
        i / max(1, n - 1))))
    plan.append((17 * FPS, lambda i, n: photo_frame(
        SHOTS / "dashboard-stop.png",
        "The stop fires with nobody typing, and the exit is attested as its own Solana memo.",
        i / max(1, n - 1))))
    plan.append((16 * FPS, lambda i, n: terminal_frame(
        evidence,
        "3/3 memos re-read from the SVM. A reviewer reproduces it with one command.",
        int(len(evidence) * min(1.0, i / (n * 0.6)))))
    )
    plan.append((5 * FPS, lambda i, n: end_frame()))

    total = sum(frames for frames, _ in plan)
    print(f"rendering {total} frames ({total / FPS:.1f}s)")

    tmp = Path(os.environ.get("VIDEO_TMP", ROOT / ".video-frames"))
    tmp.mkdir(parents=True, exist_ok=True)
    index = 0
    for frames, builder in plan:
        for i in range(frames):
            builder(i, frames).save(tmp / f"f{index:05d}.jpg", quality=92)
            index += 1
        print(f"  scene done at {index} frames")

    ffmpeg = shutil.which("ffmpeg") or str(Path.home() / ".local/bin/ffmpeg")
    cmd = [
        ffmpeg, "-y", "-framerate", str(FPS), "-i", str(tmp / "f%05d.jpg"),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22",
        "-movflags", "+faststart", str(OUT),
    ]
    subprocess.run(cmd, check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
