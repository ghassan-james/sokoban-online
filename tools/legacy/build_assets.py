"""Recompresse les images de l'ancien jeu pour le client web.

Usage : python -E tools/legacy/build_assets.py <chemin de sokoban-complet>
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "packages" / "client" / "public" / "assets"

THEMES = {"classic": "classique", "prairie": "prairie", "canyon": "canyon",
          "volcan": "volcan", "glace": "glace", "ciel": "ciel", "espace": "espace"}
WALLS = ["center", "top", "bottom", "left", "right",
         "top_left", "top_right", "bottom_left", "bottom_right"]
BORDERS = ["top", "bottom", "left", "right"]
CORNERS = ["top_left", "top_right", "bottom_left", "bottom_right"]
SPRITES = ["box", "boxOnTarget", "goal", "playerUp", "playerDown", "playerLeft", "playerRight"]


def save_fixed(src, dst, size):
    dst.parent.mkdir(parents=True, exist_ok=True)
    img = Image.open(src).convert("RGBA").resize((size, size), Image.LANCZOS)
    img.save(dst, optimize=True)


def save_max(src, dst, longest, quantize=False):
    dst.parent.mkdir(parents=True, exist_ok=True)
    img = Image.open(src).convert("RGBA")
    scale = min(1.0, longest / max(img.size))
    if scale < 1.0:
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    if quantize:  # palette 256 couleurs avec alpha : bien plus léger, visuellement équivalent
        img = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    img.save(dst, optimize=True)


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: build_assets.py <sokoban-complet>")
    legacy = Path(sys.argv[1])
    for old, new in THEMES.items():
        src, dst = legacy / "themes" / old, OUT / "themes" / new
        for v in "abcd":
            save_fixed(src / f"floor_{v}.png", dst / f"floor_{v}.png", 128)
        for w in WALLS:
            save_fixed(src / f"wall_{w}.png", dst / f"wall_{w}.png", 128)
        for b in BORDERS:
            save_max(src / f"border_{b}.png", dst / f"border_{b}.png", 512, quantize=True)
        for c in CORNERS:
            save_max(src / f"corner_{c}.png", dst / f"corner_{c}.png", 512, quantize=True)
    save_max(legacy / "themes" / "espace" / "floor_large.png",
             OUT / "themes" / "espace" / "floor_large.png", 1024)
    for s in SPRITES:
        save_fixed(legacy / f"{s}.png", OUT / "sprites" / f"{s}.png", 128)
    bg = Image.open(legacy / "background.png").convert("RGB")
    h = round(bg.height * 1920 / bg.width)
    bg.resize((1920, h), Image.LANCZOS).save(OUT / "background.webp", "WEBP", quality=82)
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"public/assets : {total / 1024 / 1024:.2f} Mo")
    if total >= 8 * 1024 * 1024:
        raise SystemExit("assets >= 8 Mo")


main()
