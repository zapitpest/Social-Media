"""Build the burn-in assets for the Zap It reel: end card + transparent caption overlays.

Everything here is 1080x1920 so the PNGs drop straight onto the 9:16 clips in any
editor. Colours and copy come from the brand style guide; Liberation Sans is the
Arial-metric stand-in for Graphik, which is the fallback the guide already allows.
"""

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920

CHARCOAL = (0x13, 0x1A, 0x1C)
DEEP_GREEN = (0x0D, 0x40, 0x2E)
BRIGHT = (0x00, 0xFF, 0x38)
WHITE = (255, 255, 255)

BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
REGULAR = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"

CAPTIONS = [
    "Pssst… smell that? Fresh pastries.",
    "Let's sneak in the back…",
    "Wait… this place is protected.",
    "Zap It protects this business.",
]


def wrap(draw, text, font, max_width):
    lines, line = [], ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if draw.textlength(trial, font=font) <= max_width or not line:
            line = trial
        else:
            lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines


def caption_overlay(text, path):
    """Transparent overlay: white text on a charcoal pill in the lower third."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    font = ImageFont.truetype(BOLD, 66)

    pad_x, pad_y, gap = 48, 34, 16
    lines = wrap(draw, text, font, W - 2 * 80 - 2 * pad_x)
    line_h = font.getbbox("Ag")[3] - font.getbbox("Ag")[1]
    text_h = len(lines) * line_h + (len(lines) - 1) * gap
    text_w = max(draw.textlength(l, font=font) for l in lines)

    box_w, box_h = text_w + 2 * pad_x, text_h + 2 * pad_y
    left = (W - box_w) / 2
    top = H * 0.70
    draw.rounded_rectangle(
        [left, top, left + box_w, top + box_h], radius=28, fill=CHARCOAL + (232,)
    )

    y = top + pad_y
    for line in lines:
        draw.text((W / 2, y), line, font=font, fill=WHITE, anchor="ma")
        y += line_h + gap

    img.save(path)
    return path


def end_card(path):
    """Deep-green card with the real logo, headline and CTA."""
    img = Image.new("RGB", (W, H), DEEP_GREEN)
    draw = ImageDraw.Draw(img)

    # Logo, scaled on aspect only — the guide forbids distorting it.
    logo = Image.open(".zapit_assets/logo_white.png").convert("RGBA")
    target_w = int(W * 0.62)
    logo = logo.resize(
        (target_w, round(logo.height * target_w / logo.width)), Image.LANCZOS
    )
    logo_y = int(H * 0.27)
    img.paste(logo, ((W - logo.width) // 2, logo_y), logo)

    y = logo_y + logo.height + 150
    headline = ImageFont.truetype(BOLD, 78)
    for line in wrap(draw, "Pest protection you can trust.", headline, W - 200):
        draw.text((W / 2, y), line, font=headline, fill=WHITE, anchor="ma")
        y += 100

    y += 46
    draw.rounded_rectangle([W / 2 - 90, y, W / 2 + 90, y + 8], radius=4, fill=BRIGHT)
    y += 74

    cta = ImageFont.truetype(REGULAR, 46)
    for line in ("Commercial pest protection", "zapitpestprotection.com.au", "9126 0555"):
        draw.text((W / 2, y), line, font=cta, fill=WHITE, anchor="ma")
        y += 68

    img.save(path)
    return path


if __name__ == "__main__":
    for i, text in enumerate(CAPTIONS, start=1):
        print(caption_overlay(text, f"zapit_reel/out/caption_{i:02d}.png"))
    print(end_card("zapit_reel/out/endcard.png"))
