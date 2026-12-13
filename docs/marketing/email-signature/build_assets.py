"""Builds the email signature images (all at 2x, shown at 1x via width/height).

Run: python build_assets.py   (needs Pillow + numpy)
Every structural line, rounded corner and icon is baked into pixels because
Gmail strips border-radius, gradients and SVG on send.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
SRC, OUT = HERE / "src", HERE / "assets"
OUT.mkdir(exist_ok=True)

CREAM = (251, 248, 243)
ESPRESSO = (46, 34, 27)
COGNAC = (156, 107, 67)
GOLD = (176, 138, 69)
LINKEDIN_BLUE = (10, 102, 194)  # #0A66C2, LinkedIn brand blue
GILT = [(0.0, (122, 85, 34)), (0.26, (176, 138, 69)), (0.43, (217, 184, 112)),
        (0.60, (160, 120, 50)), (1.0, (122, 85, 34))]
SS = 4  # supersampling for anti-aliased shapes


def gilt_at(t):
    t = t % 1.0
    for (a, ca), (b, cb) in zip(GILT, GILT[1:]):
        if a <= t <= b:
            k = (t - a) / (b - a)
            return tuple(round(ca[i] + (cb[i] - ca[i]) * k) for i in range(3))
    return GILT[-1][1]


def gilt_bar():
    w, h = 920, 6
    row = np.array([gilt_at(x / (w - 1)) for x in range(w)], dtype=np.uint8)
    Image.fromarray(np.repeat(row[None], h, 0), "RGB").save(OUT / "bar-gilt.png", optimize=True)


def pulse_rule():
    """Hairline with the quill's heartbeat pulse in the middle, like the site's rule."""
    w, h = 860, 28
    big = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    mid = h * SS // 2
    cx = w * SS // 2
    hair = GOLD + (95,)
    lw = 2 * SS // 2 * 1  # 1px at 1x == 2px at 2x
    gap = 34 * SS
    d.line([(0, mid), (cx - gap, mid)], fill=hair, width=lw)
    d.line([(cx + gap, mid), (w * SS, mid)], fill=hair, width=lw)
    u = SS * 2  # 1 unit = 1px at 1x
    pts = [(-17, 0), (-9, 0), (-6, -3), (-3, 4), (0, -6), (3, 5), (6, -2), (9, 0), (17, 0)]
    d.line([(cx + x * u, mid + y * u) for x, y in pts], fill=GOLD + (255,), width=3 * SS // 2 * 2 // 2 + SS, joint="curve")
    big.resize((w, h), Image.LANCZOS).save(OUT / "rule-pulse.png", optimize=True)


def headshot():
    im = Image.open(SRC / "headshot.jpg").convert("RGB")
    im = im.crop((24, 0, 824, 800)).resize((280, 280), Image.LANCZOS)
    s, r = 280 * SS, 16 * 2 * SS
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], r, fill=255)
    mask = mask.resize((280, 280), Image.LANCZOS)
    out = im.convert("RGBA")
    out.putalpha(mask)  # rounded corners only, no frame drawn over the photo
    out.save(OUT / "headshot.png", optimize=True)


def recolour_dark(path, colour, size, name):
    """Line icon: dark pixels become the brand colour, light pixels transparent."""
    im = Image.open(path).convert("L")
    bbox = Image.eval(im, lambda v: 255 - v).getbbox()
    im = im.crop(bbox)
    side = max(im.size)
    sq = Image.new("L", (side, side), 255)
    sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    a = Image.eval(sq.resize((size, size), Image.LANCZOS), lambda v: min(255, round(((255 - v) / 255) ** 0.55 * 255)))
    out = Image.new("RGBA", (size, size), colour + (0,))
    out.putalpha(a)
    out.save(OUT / name, optimize=True)


def linkedin(size=44):
    src = np.asarray(Image.open(SRC / "icon-linkedin-source.png").convert("RGB")).astype(int)
    r, g, b = src[..., 0], src[..., 1], src[..., 2]
    tile = (b - r) > 60
    ys, xs = np.where(tile)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    tile = tile[y0:y1, x0:x1]
    inside = np.zeros_like(tile)
    for y in range(tile.shape[0]):
        row = np.where(tile[y])[0]
        if row.size:
            inside[y, row[0]:row[-1] + 1] = True
    # soft alpha from blueness for the tile edge, letters are inside-but-not-blue
    blue = np.clip(((b - r)[y0:y1, x0:x1] - 20) / 80, 0, 1)
    letters = inside & ~tile
    h, w = tile.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    # genuine LinkedIn colours: the official blue tile with white letters
    rgba[..., :3] = LINKEDIN_BLUE
    rgba[..., 3] = np.where(inside, 255, (blue * 255)).astype(np.uint8)
    rgba[letters, :3] = (255, 255, 255)
    rgba[inside, :3] = src[y0:y1, x0:x1][inside]  # keep the source's own anti-aliased letter edges
    Image.fromarray(rgba, "RGBA").resize((size, size), Image.LANCZOS).save(OUT / "icon-linkedin.png", optimize=True)


def verified_tick(size=28):
    s = size * SS
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    c = s / 2
    pts = []
    n = 12
    for i in range(n * 2 * 6):
        t = i / (n * 2 * 6) * 2 * np.pi
        rr = c * (0.86 + 0.10 * np.cos(n * t))
        pts.append((c + rr * np.sin(t), c - rr * np.cos(t)))
    d.polygon(pts, fill=(29, 155, 240, 255))
    k = s / 28
    d.line([(8.6 * k, 14.4 * k), (12.2 * k, 18 * k), (19.6 * k, 10.2 * k)], fill=(255, 255, 255, 255),
           width=round(2.6 * k), joint="curve")
    big.resize((size, size), Image.LANCZOS).save(OUT / "badge-verified.png", optimize=True)


def logo_gif():
    """Espresso wordmark with a gilt glint that sweeps across, then rests."""
    w = 272
    mask = Image.open(SRC / "wordmark-mask.png").split()[-1]
    h = round(mask.height * w / mask.width)
    a = np.asarray(mask.resize((w, h), Image.LANCZOS)).astype(float) / 255
    xs = np.arange(w)[None, :].repeat(h, 0).astype(float)
    ys = np.arange(h)[:, None].repeat(w, 1).astype(float)
    diag = xs + ys * 0.45  # slanted glint
    span = diag.max()
    frames, durations = [], []
    sweep = 14
    for f in range(sweep + 1):
        pos = -60 + (span + 120) * f / sweep
        band = np.clip(1 - np.abs(diag - pos) / 46, 0, 1) ** 1.4
        gt = (diag - pos) / 92 + 0.43
        gold = np.stack([np.vectorize(lambda t: gilt_at(t)[i])(gt) for i in range(3)], -1)
        col = np.array(ESPRESSO)[None, None] * (1 - band[..., None]) + gold * band[..., None]
        # matte onto cream so the 1-bit transparent edge blends into the card
        rgb = col * a[..., None] + np.array(CREAM)[None, None] * (1 - a[..., None])
        frames.append(rgb.astype(np.uint8))
        durations.append(70)
    durations[-1] = 4200  # long rest on the plain espresso frame
    # cream keyline around the letters: invisible on the cream card, keeps the
    # espresso wordmark readable when a mail app darkens the card in dark mode
    from PIL import ImageFilter
    halo = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 40
    frames = [np.where((halo & (a < 0.5))[..., None], np.array(CREAM, dtype=np.uint8), f) for f in frames]
    alpha_on = halo | (a > 0.12)
    pal_frames = []
    for rgb in frames:
        im = Image.fromarray(rgb, "RGB").quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        p = np.asarray(im).copy()
        p[~alpha_on] = 255
        pal = im.getpalette()[: 255 * 3] + list(CREAM)
        out = Image.fromarray(p.astype(np.uint8), "P")
        out.putpalette(pal)
        out.info["transparency"] = 255
        pal_frames.append(out)
    # the resting frame is plain espresso: move it first so Outlook (first frame only) shows it
    pal_frames = [pal_frames[-1]] + pal_frames[:-1]
    durations = [durations[-1]] + durations[:-1]
    pal_frames[0].save(OUT / "logo-glint.gif", save_all=True, append_images=pal_frames[1:], duration=durations,
                       loop=0, transparency=255, disposal=2, optimize=False)
    print("logo", w, h)


if __name__ == "__main__":
    gilt_bar()
    pulse_rule()
    headshot()
    recolour_dark(SRC / "icon-globe-source.png", COGNAC, 44, "icon-web.png")
    linkedin()
    verified_tick()
    logo_gif()
    for p in sorted(OUT.iterdir()):
        print(p.name, Image.open(p).size, p.stat().st_size)
