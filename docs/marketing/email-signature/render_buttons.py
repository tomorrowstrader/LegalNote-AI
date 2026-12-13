"""Screenshots the site-styled pill buttons from buttons.html in headless Chrome at 2x,
with a transparent background, and trims each to its shadow.

Run: python render_buttons.py   (needs Google Chrome, Pillow, network for the Inter Tight font)
Outputs assets/btn-visit.png and assets/btn-access.png (even pixel sizes, shown at half size).
"""
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PAGE = (HERE / "buttons.html").as_uri()


def shoot(only, out):
    with tempfile.TemporaryDirectory() as tmp:
        shot = Path(tmp) / "shot.png"
        subprocess.run([
            CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--force-device-scale-factor=2", "--window-size=420,120",
            "--default-background-color=00000000", "--virtual-time-budget=6000",
            f"--user-data-dir={tmp}/profile", f"--screenshot={shot}", f"{PAGE}?only={only}",
        ], check=True, capture_output=True, timeout=90)
        im = Image.open(shot).convert("RGBA")
    a = im.split()[-1].point(lambda v: 255 if v > 2 else 0)
    x0, y0, x1, y1 = a.getbbox()
    # even dimensions so the 1x size is a whole number of pixels
    x1 += (x1 - x0) % 2
    y1 += (y1 - y0) % 2
    im = im.crop((x0, y0, x1, y1))
    im.save(HERE / "assets" / out, optimize=True)
    print(out, im.size, "shown at", (im.width // 2, im.height // 2))


if __name__ == "__main__":
    shoot("visit", "btn-visit.png")
    shoot("access", "btn-access.png")
