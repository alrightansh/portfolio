"""WebP images for the maps page (public/work/map-*), from the masters in the india-maps workspace.
Images already there are skipped; bump v1 when one changes, the site caches them for 30 days. Needs Pillow with WebP support.

    python -I tools/work/build_maps.py [path/to/india-maps]
"""
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "india-maps"
OUT = ROOT / "public" / "work"
LIMIT = 24 * 1024 * 1024  # Cloudflare refuses assets over 25 MiB

# name on the site: (master, also publish at full resolution)
MAPS = {
    "india-fine": ("lulc-india/out/india_land_cover_glc_fcs30d_2022.png", True),
    "india-worldcover": ("lulc-india/out/india_land_cover_worldcover_2021.png", True),
    "india-closeups": ("lulc-india/out/india_land_cover_worldcover_2021.png", True),
    "india-classes": ("lulc-india/out/india_class_area_glc_fcs30d_2022.png", False),
    "kerala-landcover": ("kerala/out/kerala_landcover.png", True),
    "kerala-geography": ("kerala/out/kerala_geography.png", True),
    "kerala-profile": ("kerala/out/kerala_profile.png", False),
    "plume-plan": ("plume/out/plume_plan.png", True),
    "plume-depth": ("plume/out/plume_depth.png", False),
    "plume-section": ("plume/out/plume_section.png", False),
    "plume-oblique": ("plume/out/plume_oblique.png", False),
    "hotspots-india": ("hotspots/out/hotspots_india.png", True),
    "hotspots-closeups": ("hotspots/out/closeups_30m.png", True),
    "hotspots-growth": ("hotspots/out/growth_chart.png", False),
    "glof-lakes": ("glof/out/district_lakes.png", True),
    "glof-growth": ("glof/out/gepang_gath_growth.png", False),
    "glof-path": ("glof/out/gepang_gath_flood_path.png", False),
}

# The WorldCover master is taller than WebP allows (16,383 px), so its map and its close-ups become two images. Rows of
# the master to stack for each: both keep the source notes at the foot.
ROWS = {
    "india-worldcover": [(0, 14550), (18330, 19202)],
    "india-closeups": [(14600, 19202)],
}

# Flat class colours at this size: lossless is quicker, smaller and exact (lossy ran for over 6 minutes, unfinished).
LOSSLESS = {"india-fine", "india-worldcover"}


def stack(img, rows):
    out = Image.new("RGB", (img.width, sum(b - a for a, b in rows)))
    y = 0
    for a, b in rows:
        out.paste(img.crop((0, a, img.width, b)), (0, y))
        y += b - a
    return out


def main():
    total = 0
    for name, (master, full) in MAPS.items():
        if (OUT / f"map-{name}-v1-3200.webp").exists():
            continue
        img = Image.open(SRC / master).convert("RGB")
        if name in ROWS:
            img = stack(img, ROWS[name])
        for w in (800, 1600, 3200):
            out = OUT / f"map-{name}-v1-{w}.webp"
            img.resize((w, round(img.height * w / img.width)), Image.LANCZOS).save(out, "WEBP", quality=82, method=6)
            total += out.stat().st_size
        note = ""
        if full:
            out = OUT / f"map-{name}-v1-full.webp"
            if name in LOSSLESS:
                img.save(out, "WEBP", lossless=True, quality=20, method=1)
            else:
                img.save(out, "WEBP", quality=85, method=4)
            size = out.stat().st_size
            if size > LIMIT:
                sys.exit(f"{out.name} is {size >> 20} MB, over the hosting limit")
            total += size
            note = f"full {size / 1e6:.1f} MB"
        print(name, img.size, note, flush=True)
    print(f"total {total / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
