"""Generate platform icons from the verified approved RuStore artwork derivative.

Original SHA-256 e6aee06bf23aef1c4fe30b76ed4a5311ff3be9b7f75d06586c7bffdade52042a.
The 512px WebP source is a compressed export of that exact artwork, not a redraw.
Requires Pillow 11.3.0. No external image downloads.
"""
from pathlib import Path
from hashlib import sha256
from PIL import Image, ImageStat
import argparse

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "branding" / "forma-icon-source.webp"
EXPECTED = "9683445f3222a3b245f0cf516d576e420e4b43e7cb456f37294a983c9bb104fb"
assert sha256(SOURCE.read_bytes()).hexdigest() == EXPECTED, "Unexpected Forma icon source"
image = Image.open(SOURCE).convert("RGB")
assert image.size == (512, 512)
resample = Image.Resampling.LANCZOS
bg = tuple(round(v) for v in ImageStat.Stat(image.crop((0, 0, 16, 16))).mean)

def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG", optimize=True)

def padded(size, factor):
    # Extend the approved image with a dark border to protect the wordmark
    # against circular and adaptive launcher masks.
    scaled = round(size * factor)
    canvas = Image.new("RGB", (size, size), bg)
    canvas.paste(image.resize((scaled, scaled), resample), ((size-scaled)//2, (size-scaled)//2))
    return canvas

def web():
    out = ROOT / "public" / "icons"
    for size in (32, 180, 192, 512):
        save(image.resize((size, size), resample), out / f"forma-{size}.png")
    save(padded(512, .88), out / "forma-maskable-512.png")
    # Keep the approved illustration, remove the obsolete baked-in top logo,
    # slogan, and decorative bottom progress bar. New brand/progress are DOM.
    artwork = Image.open(ROOT / "public" / "splash-v1.8.jpg").convert("RGB")
    w, h = artwork.size
    artwork.crop((0, round(h * .155), w, round(h * .884))).save(out / "splash-art.jpg", quality=94, optimize=True)

def android():
    res = ROOT / "android" / "app" / "src" / "main" / "res"
    if not res.is_dir():
        raise SystemExit("Create and sync the Capacitor Android project first")
    # Delete only generated obsolete launcher resources, never application data.
    for folder in res.iterdir():
        if folder.is_dir() and folder.name.startswith(("mipmap", "drawable")):
            for old in folder.iterdir():
                if old.is_file() and old.stem in ("ic_launcher", "ic_launcher_round", "ic_launcher_foreground"):
                    old.unlink()
    for density, size, layer in (("mdpi",48,108),("hdpi",72,162),("xhdpi",96,216),("xxhdpi",144,324),("xxxhdpi",192,432)):
        target = res / f"mipmap-{density}"
        save(image.resize((size,size),resample), target / "ic_launcher.png")
        save(padded(size,.88), target / "ic_launcher_round.png")
        save(padded(layer,.72), target / "ic_launcher_foreground.png")
    adaptive = res / "mipmap-anydpi-v26"
    adaptive.mkdir(parents=True, exist_ok=True)
    xml = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/forma_launcher_background" />\n    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n</adaptive-icon>\n'
    for name in ("ic_launcher","ic_launcher_round"):
        (adaptive / f"{name}.xml").write_text(xml, encoding="utf-8")
    (res / "values" / "forma_icon_colors.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="forma_launcher_background">#%02x%02x%02x</color></resources>\n' % bg, encoding="utf-8")

parser = argparse.ArgumentParser()
parser.add_argument("--android", action="store_true")
args = parser.parse_args()
web()
if args.android:
    android()
print("Forma approved icon resources generated")
