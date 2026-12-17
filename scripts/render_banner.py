#!/usr/bin/env python3
"""render_banner.py — re-render the banner rasters from banner-v2.svg.

The README shows banner-v2.svg, but GitHub's social/app preview and other
clients render a RASTER (banner-v2.png / .jpg). Those are baked copies: a count
bump edits the SVG text, and the rasters silently keep the old number until
someone re-renders them. `scripts/check_doc_counts.py` guards against that by
comparing a sidecar hash (assets/banner-v2.svg.sha256) to the current SVG; this
script is the one-command fix it points at.

Run it after any change to banner-v2.svg:

    python3 scripts/render_banner.py          # re-render PNG + JPG, update the sidecar
    python3 scripts/render_banner.py --check   # exit 1 if the rasters are stale (no render)

PNG renderer: headless Chrome (faithful to how the preview renders), falling
back to cairosvg. JPG: sips (macOS) or Pillow. The gate checks the SVG hash, not
raster bytes, so cross-machine anti-aliasing differences never fail CI — only an
un-re-rendered SVG does.

Stdlib for --check; rendering needs Chrome or cairosvg, and sips or Pillow.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG = os.path.join(REPO, "assets", "banner-v2.svg")
PNG = os.path.join(REPO, "assets", "banner-v2.png")
JPG = os.path.join(REPO, "assets", "banner-v2.jpg")
SIDECAR = os.path.join(REPO, "assets", "banner-v2.svg.sha256")

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    shutil.which("google-chrome"),
    shutil.which("chromium"),
    shutil.which("chromium-browser"),
]


def svg_hash() -> str:
    with open(SVG, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def stored_hash() -> str | None:
    if not os.path.exists(SIDECAR):
        return None
    with open(SIDECAR, encoding="utf-8") as f:
        parts = f.read().split()
    return parts[0] if parts else None


def svg_dimensions() -> tuple[int, int]:
    text = open(SVG, encoding="utf-8").read()
    m = re.search(r'viewBox="0 0 (\d+) (\d+)"', text)
    if m:
        return int(m.group(1)), int(m.group(2))
    w = re.search(r'width="(\d+)"', text)
    h = re.search(r'height="(\d+)"', text)
    return (int(w.group(1)) if w else 1920, int(h.group(1)) if h else 800)


def _render_png_chrome(width: int, height: int) -> bool:
    chrome = next((c for c in CHROME_CANDIDATES if c and os.path.exists(c)), None)
    if not chrome:
        return False
    with tempfile.TemporaryDirectory() as d:
        shutil.copy(SVG, os.path.join(d, "banner-v2.svg"))
        html = os.path.join(d, "wrap.html")
        with open(html, "w", encoding="utf-8") as f:
            f.write(
                "<!doctype html><html><head><meta charset='utf-8'>"
                "<style>html,body{margin:0;padding:0}"
                f"img{{display:block;width:{width}px;height:{height}px}}</style></head>"
                f"<body><img src='banner-v2.svg' width='{width}' height='{height}'></body></html>"
            )
        r = subprocess.run(
            [chrome, "--headless", "--disable-gpu", "--hide-scrollbars",
             "--force-device-scale-factor=1", f"--window-size={width},{height}",
             f"--screenshot={PNG}", f"file://{html}"],
            capture_output=True, timeout=120,
        )
        return r.returncode == 0 and os.path.exists(PNG)


def _render_png_cairosvg(width: int, height: int) -> bool:
    try:
        import cairosvg  # noqa: PLC0415
    except ImportError:
        return False
    cairosvg.svg2png(url=SVG, write_to=PNG, output_width=width, output_height=height)
    return os.path.exists(PNG)


def _png_to_jpg() -> bool:
    if shutil.which("sips"):
        r = subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82",
                            PNG, "--out", JPG], capture_output=True)
        if r.returncode == 0 and os.path.exists(JPG):
            return True
    try:
        from PIL import Image  # noqa: PLC0415
        Image.open(PNG).convert("RGB").save(JPG, "JPEG", quality=82)
        return os.path.exists(JPG)
    except Exception:
        return False


def render() -> int:
    width, height = svg_dimensions()
    if not (_render_png_chrome(width, height) or _render_png_cairosvg(width, height)):
        print("render_banner: no PNG renderer available (need headless Chrome or cairosvg)",
              file=sys.stderr)
        return 2
    if not _png_to_jpg():
        print("render_banner: rendered PNG but could not make JPG (need sips or Pillow)",
              file=sys.stderr)
        return 2
    h = svg_hash()
    with open(SIDECAR, "w", encoding="utf-8") as f:
        f.write(f"{h}  banner-v2.svg\n")
    print(f"render_banner: wrote {os.path.relpath(PNG, REPO)}, {os.path.relpath(JPG, REPO)} "
          f"({width}x{height}); sidecar hash {h[:12]}…")
    return 0


def check() -> int:
    missing = [p for p in (PNG, JPG) if not os.path.exists(p)]
    if missing:
        print("render_banner --check: raster(s) missing: "
              + ", ".join(os.path.relpath(p, REPO) for p in missing), file=sys.stderr)
        return 1
    if stored_hash() != svg_hash():
        print("render_banner --check: STALE — banner-v2.svg changed since the rasters were "
              "rendered. Run `python3 scripts/render_banner.py`.", file=sys.stderr)
        return 1
    print("render_banner --check: rasters are in sync with banner-v2.svg.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="re-render banner rasters from banner-v2.svg")
    ap.add_argument("--check", action="store_true",
                    help="only verify freshness (exit 1 if stale); do not render")
    args = ap.parse_args()
    return check() if args.check else render()


if __name__ == "__main__":
    sys.exit(main())
