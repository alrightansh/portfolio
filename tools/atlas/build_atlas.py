"""Data layers of the flight's five map stops (public/atlas/), cut from the india-maps workspace.
Classes are nearest neighbour or majority only, never smoothed: textures of class numbers (idx x 4 in one channel).
Needs that workspace's Python environment. One set at a time, so they can run side by side:

    python -I tools/atlas/build_atlas.py <path/to/india-maps> india|kerala|growth|plume|glof
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from PIL import Image, ImageDraw
from pyproj import CRS as PCRS, Transformer
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from rasterio.warp import reproject
from scipy.ndimage import distance_transform_edt, gaussian_filter

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "public" / "atlas"
V = "v1"
ALBERS = "+proj=aea +lat_1=12 +lat_2=32 +lat_0=22 +lon_0=82.5 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
INDIA = (-1_450_000, -1_660_000, 1_450_000, 1_700_000)   # the frame of the india-maps rasters
WC = [10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]       # WorldCover codes: class number = position + 1
GLC = [10, 11, 12, 20, 51, 52, 61, 62, 71, 72, 81, 82, 91, 92, 120, 121, 122, 130, 140, 150, 152, 153, 181, 182, 183, 184,
       185, 186, 187, 190, 200, 201, 202, 210, 220]
STEP = 4
UTM = "EPSG:32643"


def lut(codes):
    t = np.zeros(256, "uint8")
    for i, c in enumerate(codes):
        t[c] = i + 1
    return t


def save(name, a, **kw):
    """WebP; a: uint8, one band or three. Lossless unless a quality is given."""
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / f"{name}-{V}.webp"
    im = Image.fromarray(a)
    im.save(p, **(kw or dict(lossless=True, quality=60, method=4, exact=True)))
    print(f"{p.name:28s} {im.size} {p.stat().st_size / 1024:8.0f} KB", flush=True)


def save_dem(name, z):
    p = OUT / f"{name}-{V}.bin"
    OUT.mkdir(parents=True, exist_ok=True)
    np.clip(np.rint(z), 0, 65535).astype("<u2").tofile(p)
    print(f"{p.name:28s} {z.shape[::-1]} max {z.max():.0f} {p.stat().st_size / 1024:8.0f} KB", flush=True)


def save_json(name, d):
    (OUT / f"{name}-{V}.json").write_text(json.dumps(d, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def normal_map(name, z, res, quality=88, wide=None):
    """Surface normal x (east), y (north) in red and green, openness to the sky in blue."""
    dy, dx = np.gradient(z.astype("float64"), res)
    n = np.dstack([-dx, dy, np.ones_like(z)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    wide = wide or 12
    low = gaussian_filter(z.astype("float64"), wide) - z
    sky = 1 - np.clip(low / (0.25 * wide * res * 0.35), 0, 1)
    save(name, np.rint(np.dstack([n[..., 0] * 127.5 + 127.5, n[..., 1] * 127.5 + 127.5, sky * 255])).astype("uint8"),
         quality=quality, method=6)


def warp(paths, box, size, crs, how=Resampling.nearest, band=1, dtype="uint8", nodata=0):
    """One band of several files on a grid over box; the first file with data wins."""
    out = np.full((size[1], size[0]), nodata, dtype)
    left = np.ones(out.shape, bool)
    b = Transformer.from_crs(crs, 4326, always_xy=True).transform_bounds(*box)
    for p in paths:
        with rasterio.open(p) as ds:
            db = Transformer.from_crs(ds.crs, 4326, always_xy=True).transform_bounds(*ds.bounds)
            if db[0] > b[2] or db[2] < b[0] or db[1] > b[3] or db[3] < b[1]:
                continue
            part = np.full(out.shape, nodata, dtype)
            reproject(rasterio.band(ds, band), part, dst_transform=from_bounds(*box, *size), dst_crs=crs, resampling=how,
                      src_nodata=nodata, dst_nodata=nodata, warp_mem_limit=512)
        m = left & (part != nodata)
        out[m] = part[m]
        left &= ~m
    return out


def around(lon, lat, width, crs, height=None):
    x, y = Transformer.from_crs(4326, crs, always_xy=True).transform(lon, lat)
    x, y, h = round(x, -1), round(y, -1), height or width
    return x - width / 2, y - h / 2, x + width / 2, y + h / 2


def uvbox(box, frame):
    """[u0, v0, u1, v1] of a box in its map (v = 0 north)."""
    w, h = frame[2] - frame[0], frame[3] - frame[1]
    return [(box[0] - frame[0]) / w, (frame[3] - box[3]) / h, (box[2] - frame[0]) / w, (frame[3] - box[1]) / h]


def uv(x, y, frame):
    return [round((x - frame[0]) / (frame[2] - frame[0]), 6), round((frame[3] - y) / (frame[3] - frame[1]), 6)]


def mask(gdf, box, size, touched=False):
    return rasterize(gdf.geometry, out_shape=(size[1], size[0]), transform=from_bounds(*box, *size), all_touched=touched, dtype="uint8")


def cover(gdf, box, size, k=4):
    """Share of each cell inside the shapes, 0 to 1."""
    big = mask(gdf, box, (size[0] * k, size[1] * k)).astype("float32")
    return big.reshape(size[1], k, size[0], k).mean((1, 3))


def places(rows, frame, crs):
    t = Transformer.from_crs(4326, crs, always_xy=True)
    return [[n, *uv(*t.transform(lon, lat), frame)] for n, lon, lat in rows]


GLC_TILES = sorted((SRC / "data/glc_fcs30d/tiles").glob("*_Annual_*.tif"))
WC_TILES = sorted((SRC / "data/worldcover").glob("*_Map.tif"))
CITIES = [("Delhi", 77.209, 28.614), ("Mumbai", 72.878, 19.076), ("Kolkata", 88.364, 22.573), ("Bengaluru", 77.594, 12.972),
          ("Chennai", 80.271, 13.083), ("Hyderabad", 78.487, 17.385), ("Coimbatore", 76.956, 11.017), ("Pune", 73.857, 18.52)]


def india():
    size = (1160, 1344)
    res = 2500
    merc = np.zeros((8 * 256, 7 * 256), "float32")
    for i, x in enumerate(range(43, 50)):
        for j, y in enumerate(range(24, 32)):
            t = np.asarray(Image.open(SRC / f"data/terrarium6/6_{x}_{y}.png").convert("RGB")).astype("float32")
            merc[j * 256:j * 256 + 256, i * 256:i * 256 + 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    r, tile = 20037508.342789244, 2 * 20037508.342789244 / 64
    z = np.zeros((size[1], size[0]), "float32")
    reproject(merc, z, src_transform=from_bounds(43 * tile - r, r - 32 * tile, 50 * tile - r, r - 24 * tile, 7 * 256, 8 * 256),
              src_crs="EPSG:3857", dst_transform=from_bounds(*INDIA, *size), dst_crs=ALBERS, resampling=Resampling.average)
    z = z.clip(0)
    normal_map("in-normal", z, res)
    dem = np.asarray(Image.fromarray(z).resize((388, 449), Image.BOX))
    save_dem("in-dem", dem)

    states = gpd.read_file(SRC / "data/boundaries/india_states_ind_pov.gpkg").to_crs(ALBERS)
    outline = gpd.read_file(SRC / "data/boundaries/india_outline_ind_pov.gpkg").to_crs(ALBERS)
    k = 2
    big = (size[0] * k, size[1] * k)
    lines = [np.asarray(Image.fromarray(mask(gpd.GeoDataFrame(geometry=g.boundary), INDIA, big, True) * 255).resize(size, Image.BOX))
             for g in (outline, states)]
    save("in-lines", np.dstack([*lines, np.rint(cover(outline, INDIA, size) * 255).astype("uint8")]), quality=90, method=6)

    with rasterio.open(SRC / "lulc-india/work/glc_majority_250m.tif") as ds:
        glc = lut(GLC)[ds.read(1)]
        glc[ds.read(1) == 255] = 0
    for name, n in (("in-fine", 5), ("in-fine-sm", 10)):         # majority of the 250 m cells: 1.25 and 2.5 km
        save(name, majority(glc, n) * STEP)
    patches = {}
    for name, lon, lat in (("sundarbans", 88.80, 21.93), ("harike", 74.97, 31.14), ("delhi", 77.22, 28.62)):
        near = around(lon, lat, 20480, ALBERS)
        inside = mask(outline, near, (2048, 2048)) > 0
        wc = lut(WC)[warp(WC_TILES, near, (2048, 2048), ALBERS)] * inside
        fine = lut(GLC)[warp(GLC_TILES, near, (2048, 2048), ALBERS, band=23)] * inside
        save(f"in-{name}", np.dstack([wc * STEP, fine * STEP, np.zeros_like(wc)]))
        cx, cy = (near[0] + near[2]) / 2, (near[1] + near[3]) / 2
        c, r0 = round((cx - INDIA[0]) / 250), round((INDIA[3] - cy) / 250)
        h = 512
        pad = np.pad(glc, h)[r0:r0 + 2 * h, c:c + 2 * h]
        save(f"in-{name}-mid", pad * STEP)
        far = (INDIA[0] + (c - h) * 250, INDIA[3] - (r0 + h) * 250, INDIA[0] + (c + h) * 250, INDIA[3] - (r0 - h) * 250)
        patches[name] = {"near": uvbox(near, INDIA), "mid": uvbox(far, INDIA)}
        top = lambda a, codes: {codes[i - 1]: round(float((a == i).sum() / (a > 0).sum()) * 100, 1) for i in range(1, len(codes) + 1) if (a == i).mean() > .02}
        print(name, "WC %", top(wc, WC), "GLC %", top(fine, GLC), "inside", inside.mean())
    save_json("in-meta", {"dem": {"w": 388, "h": 449, "max": int(dem.max())}, "km": [2900, 3360], "patches": patches,
                          "cities": places(CITIES, INDIA, ALBERS), "states": [[s.state, *uv(s.geometry.representative_point().x, s.geometry.representative_point().y, INDIA)]
                                                                              for s in states.itertuples()]})


def majority(a, n):
    """Commonest class of n x n cells, by votes per class; no data only where nothing else votes."""
    h, w = a.shape[0] // n, a.shape[1] // n
    a = a[:h * n, :w * n]
    best, out = np.zeros((h, w), "int32"), np.zeros((h, w), "uint8")
    for c in np.unique(a[a > 0]):
        v = (a == c).reshape(h, n, w, n).sum((1, 3))
        m = v > best
        best[m], out[m] = v[m], c
    out[(a > 0).reshape(h, n, w, n).sum((1, 3)) * 2 < n * n] = 0
    return out


def kerala():
    frame = (478_000, 911_000, 772_000, 1_421_000)
    G = SRC / "data/kerala/osm/kerala_clean.gpkg"
    state = gpd.read_file(G, layer="state").to_crs(UTM)
    dem_tiles = sorted((SRC / "data/kerala/dem").glob("*.tif"))
    wc_tiles = sorted((SRC / "data/kerala/worldcover").glob("*_Map.tif"))
    size = (1176, 2040)
    z = warp(dem_tiles, frame, size, UTM, Resampling.average, dtype="float32", nodata=-9999.0)
    z = np.where(z < 0, 0, z)
    normal_map("ke-normal", z, 250)
    dem = np.asarray(Image.fromarray(z).resize((294, 510), Image.BOX))
    save_dem("ke-dem", dem)
    fine = lut(WC)[warp(wc_tiles, frame, (size[0] * 5, size[1] * 5), UTM)]
    fine *= mask(state, frame, (size[0] * 5, size[1] * 5))
    line = Image.fromarray(mask(gpd.GeoDataFrame(geometry=state.boundary), frame, (size[0] * 2, size[1] * 2), True) * 255).resize(size, Image.BOX)
    save("ke-cover", np.dstack([majority(fine, 5) * STEP, np.asarray(line) // 8 * 8, np.zeros(size[::-1], "uint8")]))
    patches = {}
    for name, lon, lat in (("kochi", 76.285, 9.985), ("kuttanad", 76.42, 9.475), ("munnar", 77.075, 10.125)):
        box = around(lon, lat, 20480, UTM)
        inside = mask(state, box, (2048, 2048))
        wc = lut(WC)[warp(wc_tiles, box, (2048, 2048), UTM)] * inside
        save(f"ke-{name}", wc * STEP)
        pz = warp(dem_tiles, box, (683, 683), UTM, Resampling.bilinear, dtype="float32", nodata=-9999.0)
        pz = np.where(pz < 0, 0, pz)
        normal_map(f"ke-{name}-normal", pz, 20480 / 683)
        small = np.asarray(Image.fromarray(pz).resize((257, 257), Image.BILINEAR))
        save_dem(f"ke-{name}-dem", small)
        patches[name] = {"near": uvbox(box, frame), "dem": 257}
        print(name, {WC[i - 1]: round(float((wc == i).sum() / (wc > 0).sum()) * 100, 1) for i in range(1, 12) if (wc == i).any()}, "height", pz.min(), pz.max())
    p = pd.read_csv(SRC / "kerala/out/profile_kochi_anamudi.csv")
    x, y = Transformer.from_crs(4326, UTM, always_xy=True).transform(p.lon.values, p.lat.values)
    cut = p.distance_km <= 92.98
    pick = np.append(np.arange(0, cut.sum() - 10, 10), p.elevation_m[cut].idxmax())      # every 300 m, and the summit
    rows = [[*uv(x[i], y[i], frame), round(float(p.distance_km[i]), 2), round(float(p.elevation_m[i]), 1)] for i in pick]
    towns = [("Kochi", 76.267, 9.931), ("Thiruvananthapuram", 76.937, 8.524), ("Kozhikode", 75.78, 11.259), ("Kannur", 75.37, 11.875), ("Palakkad", 76.655, 10.787),
             ("Kottayam", 76.522, 9.592), ("Alappuzha", 76.339, 9.498), ("Munnar", 77.06, 10.089), ("Anamudi 2,695 m", 77.0605, 10.1695)]
    save_json("ke-meta", {"dem": {"w": 294, "h": 510, "max": int(dem.max())}, "km": [294, 510], "patches": patches, "line": rows, "towns": places(towns, frame, UTM)})
    print("profile", len(rows), rows[0], rows[-1])


def growth():
    g = np.load(SRC / "hotspots/work/grid.npz")
    built, land = g["built"], np.maximum(g["land"], 1e-6)
    inside = g["land"] > 0
    print("land unit check", g["land"].max(), "built sums", built[0].sum(), built[-1].sum())
    share = np.where(inside, built / land, 0).clip(0, 1)
    f = [np.rint(np.sqrt(share[k]) * 255).astype("uint8") for k in range(0, 23, 2)]     # 2000, 2002 ... 2022
    tiles = [np.block([[f[c], f[c + 3]], [f[c + 6], f[c + 9]]]) for c in range(3)]        # 2 x 2 tiles, three years each
    save("gr-years", np.dstack(tiles))
    hot = g["cls"] == 3
    r, c = np.nonzero(hot)
    pp = (share[22] - share[0])[hot] * 100
    d = np.stack([c, r, np.rint(pp.clip(0, 100) * 100), np.rint(g["z"][hot].clip(0, 80) * 100)], 1).astype("<u2")
    d.tofile(OUT / f"gr-cells-{V}.bin")
    growth_all = (built[22] - built[0]).sum()
    print("cells", len(d), "pp", pp.min(), np.percentile(pp, [50, 95]), pp.max(), "z", g["z"][hot].min(), g["z"].max(),
          "share of growth", (built[22] - built[0])[hot].sum() / growth_all, "share of land", g["land"][hot].sum() / g["land"].sum())
    clusters = pd.read_csv(SRC / "hotspots/out/clusters.csv").head(8)
    cl = [[t.name, *uv(t.peak_x, t.peak_y, INDIA), round(t.growth_km2)] for t in clusters.itertuples()]
    close = pd.read_csv(SRC / "hotspots/out/closeups.csv")
    patches = {}
    n = 2640
    for t in close[close.name.isin(["Delhi", "Bengaluru", "Coimbatore"])].itertuples():
        box = around(t.centre_lon, t.centre_lat, n * 30, ALBERS)
        code = city(box, n)
        km2 = np.bincount(code.ravel(), minlength=25)[1:24] * 0.0009
        cum = np.cumsum(km2)
        name = t.name.lower()
        save(f"gr-{name}", code * 10)
        patches[name] = {"near": uvbox(box, INDIA), "built": [round(float(v), 1) for v in cum]}
        print(name, "2000", cum[0], "vs", t.built_2000_km2, "| 2022", cum[-1], "vs", t.built_2000_km2 + t.y2001_2007_km2 + t.y2008_2015_km2 + t.y2016_2022_km2)
    nat = pd.read_csv(SRC / "hotspots/out/national_built_by_year.csv")
    save_json("gr-meta", {"national": [round(v) for v in nat.built_km2], "clusters": cl, "patches": patches})


def city(box, n):
    """Year each 30 m pixel now built-up was first mapped as built: 1 = 2000 or before, 23 = 2022; 24 = water."""
    code, seen = np.zeros((n, n), "uint8"), np.zeros((n, n), bool)
    for k in range(23):
        b = warp(GLC_TILES, box, (n, n), ALBERS, band=k + 1) == 190
        code[b & ~seen] = k + 1
        seen |= b
    last = warp(GLC_TILES, box, (n, n), ALBERS, band=23)
    code[last != 190] = 0
    code[last == 210] = 24
    return code


def plume():
    g = np.load(SRC / "data/plume/derived/grid.npz")
    tce, top, tops, botm, idom = g["tce"], g["top"], g["tops"], g["botm"], g["idom"]
    cuts = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]
    lev = np.searchsorted(cuts, tce, side="right")
    lev[~idom] = 0
    any_ = lev.max(0) > 0
    rows, cols = np.nonzero(any_.any(1))[0], np.nonzero(any_.any(0))[0]
    r0, r1, c0, c1 = max(rows[0] - 14, 0), min(rows[-1] + 15, 288), max(cols[0] - 26, 0), min(cols[-1] + 27, 224)
    print("plume rows", rows[0], rows[-1], "cols", cols[0], cols[-1], "crop", r0, r1, c0, c1, "cells", (lev > 0).sum(), "area sq mi", any_.sum() * 125**2 / 5280**2)
    lev, zt, zb = (a[:, r0:r1, c0:c1] for a in (lev, top - tops, top - botm))   # depth below land surface, ft
    on = idom[:, r0:r1, c0:c1]
    nl, h, w = lev.shape
    faces = []

    def add(d, k, i, j, other):
        a = lev[k, i, j]
        faces.append(np.stack([j | (i << 8), d | (a << 4) | (other << 8), np.rint(zt[k, i, j].clip(0) * 10).astype(int), np.rint(zb[k, i, j].clip(0) * 10).astype(int)], 1))

    pad = np.pad(lev, ((0, 0), (1, 1), (1, 1)))
    for d, (di, dj) in enumerate(((0, 1), (0, -1), (-1, 0), (1, 0))):            # east, west, north, south of the grid
        o = pad[:, 1 + di:1 + di + h, 1 + dj:1 + dj + w]
        k, i, j = np.nonzero(lev > o)
        add(d, k, i, j, o[k, i, j])
    above = np.zeros_like(lev)
    last = np.zeros((h, w), lev.dtype)
    for k in range(nl):
        above[k] = last
        last = np.where(on[k], lev[k], last)
    below = np.zeros_like(lev)
    last = np.zeros((h, w), lev.dtype)
    for k in reversed(range(nl)):
        below[k] = last
        last = np.where(on[k], lev[k], last)
    k, i, j = np.nonzero(lev > 0)                                                  # every top face: they cap a cut by depth
    add(4, k, i, j, above[k, i, j])
    k, i, j = np.nonzero(lev > below)
    add(5, k, i, j, below[k, i, j])
    f = np.concatenate(faces)
    order = np.random.default_rng(1).permutation(len(f))                         # any prefix is an even sample
    f = f[np.argsort(order)]
    OUT.mkdir(parents=True, exist_ok=True)
    f.astype("<u2").tofile(OUT / f"pl-faces-{V}.bin")
    print("faces", len(f), f"{len(f) * 8 / 1024:.0f} KB", "deepest", zb[lev > 0].max())

    x0, y0, a = 2.13271342e6, 1.59184200e5, np.radians(18)
    ft = 125.0
    c, s = np.cos(a), np.sin(a)

    def to_rc(x, y):
        dx, dy = np.asarray(x) - x0, np.asarray(y) - y0
        return 288 - (-dx * s + dy * c) / ft - r0, (dx * c + dy * s) / ft - c0

    px = 12
    bm = SRC / "data/plume/basemap"
    rd = lambda n: pd.concat([gpd.read_file(bm / f"tl_2024_{q}_{n}.zip") for q in ("36059", "36103")]).to_crs(4456)
    roads, water = rd("roads"), rd("areawater")
    img = [Image.new("L", (w * px, h * px)) for _ in range(3)]
    pen = [ImageDraw.Draw(i) for i in img]
    for kind, chan, width in (("S1400", 0, 3), ("S1200", 1, 6), ("S1100", 1, 10)):
        for geom in roads[roads.MTFCC == kind].geometry.explode():
            q, p = to_rc(*np.asarray(geom.coords)[:, :2].T)
            if p.max() > 0 and p.min() < w and q.max() > 0 and q.min() < h:
                pen[chan].line([(m * px, n * px) for m, n in zip(p, q)], fill=255, width=width, joint="curve")
    for geom in water.geometry.explode():
        q, p = to_rc(*np.asarray(geom.exterior.coords)[:, :2].T)
        if p.max() > 0 and p.min() < w and q.max() > 0 and q.min() < h:
            pen[2].polygon([(m * px, n * px) for m, n in zip(p, q)], fill=255)
    small = [np.asarray(i.resize((w * px // 2, h * px // 2), Image.BOX)) for i in img]
    save("pl-streets", np.dstack(small), quality=86, method=6)
    pl = gpd.read_file(bm / "tl_2024_36_place.zip").to_crs(4456)
    names = []
    for n in ("Bethpage", "Levittown", "Massapequa", "North Massapequa", "Seaford", "Wantagh", "Plainedge", "Farmingdale", "Hicksville", "Plainview", "South Farmingdale", "Old Bethpage"):
        m = pl[pl.NAME == n]
        if len(m):
            q, p = to_rc(m.geometry.iloc[0].representative_point().x, m.geometry.iloc[0].representative_point().y)
            if 4 < p < w - 4 and 4 < q < h - 4:
                names.append([n, round(float(p) / w, 4), round(float(q) / h, 4)])
    k, i, j = np.unravel_index(np.argmax(tce[:, r0:r1, c0:c1]), lev.shape)
    ij = np.argwhere(lev.max(0) >= 1)
    save_json("pl-meta", {"w": int(w), "h": int(h), "cellFt": 125, "cuts": cuts, "deepest": round(float(zb[lev > 0].max()), 1), "places": names,
                          "peak": [round((int(j) + .5) / w, 4), round((int(i) + .5) / h, 4), round(float((zt[k, i, j] + zb[k, i, j]) / 2))],
                          "south": round(float(ij[:, 0].max()) / h, 4), "north": round(float(ij[:, 0].min()) / h, 4), "turn": 18})
    print("places", names)


def glof():
    frame = (623_000, 3_511_010, 881_000, 3_686_000)
    G = SRC / "glof/data"
    dem_file = G / "alos_30m.tif"

    def dem_on(box, size, how=Resampling.average):
        a = np.zeros((size[1], size[0]), "float32")
        with rasterio.open(dem_file) as ds:
            reproject(rasterio.band(ds, 1), a, dst_transform=from_bounds(*box, *size), dst_crs=UTM, resampling=how)
        return a

    size = (1720, 1167)
    z = dem_on(frame, size)
    low = 0
    normal_map("gl-normal", z, 150)
    dem = dem_on(frame, (430, 292))
    save_dem("gl-dem", dem - low)
    gp = G / "glof_lahaul_spiti.gpkg"
    glaciers = gpd.read_file(G / "glaciers.gpkg")
    area = gpd.read_file(gp, layer="study_area")
    print(area[["name", "area_km2"]])
    line = Image.fromarray(mask(gpd.GeoDataFrame(geometry=area.iloc[[0]].boundary), frame, (size[0] * 2, size[1] * 2), True) * 255).resize(size, Image.BOX)
    save("gl-mask", np.dstack([np.rint(cover(glaciers, frame, size, 3) * 255).astype("uint8"), np.asarray(line),
                              np.rint(cover(area.iloc[[0]], frame, size, 2) * 255).astype("uint8")]), quality=88, method=6)
    lakes = gpd.read_file(gp, layer="lakes")
    cls = gpd.read_file(gp, layer="lake_susceptibility").set_index("lake_id").susceptibility.to_dict()
    kinds = {"Very high": 5, "High": 4, "Medium": 3, "Low": 2, "Very low": 1}
    pts = [[*uv(p.x, p.y, frame), round(a, 2), kinds.get(cls.get(i), 0)] for p, a, i in zip(lakes.geometry.representative_point(), lakes.area_ha, lakes.lake_id)]

    s2 = rasterio.open(G / "sentinel2_20260925.tif")
    with s2 as ds:
        img, sb = ds.read().astype("float32"), tuple(ds.bounds)
    lo, hi = np.percentile(img[:, ::7, ::7], 1), np.percentile(img[:, ::7, ::7], 97)
    rgb = (((img - lo) / (hi - lo)).clip(0, 1) ** 0.62 * 255).astype("uint8").transpose(1, 2, 0)
    path = Image.fromarray(rgb).resize((1900, 1450), Image.LANCZOS)
    save("gl-path", np.asarray(path), quality=84, method=6)
    lb = (704_400, 3_597_600, 712_400, 3_603_600)
    r, c = round((sb[3] - lb[3]) / 10), round((lb[0] - sb[0]) / 10)
    save("gl-lake", rgb[r:r + 600, c:c + 800], quality=90, method=6)
    patches = {}
    for name, box, grid, nsize in (("path", sb, (381, 291), (1267, 967)), ("lake", lb, (267, 201), (534, 400))):
        save_dem(f"gl-{name}-dem", dem_on(box, grid, Resampling.bilinear) - low)
        normal_map(f"gl-{name}-normal", dem_on(box, nsize, Resampling.bilinear), (box[2] - box[0]) / nsize[0])
        patches[name] = {"near": uvbox(box, frame), "w": grid[0], "h": grid[1]}

    zones = gpd.read_file(gp, layer="pilot_flood_zones")
    fs = (1900, 1450)
    ch = []
    for sc in ("low", "medium", "high"):
        zone = zones[zones.scenario == sc]
        a = cover(zone[zone.zone == "modelled flood"], sb, fs, 2)
        b = cover(zone[zone.zone != "modelled flood"], sb, fs, 2)
        ch.append(np.rint(np.maximum(a, b * 0.45) * 255).astype("uint8"))
    save("gl-flood", np.dstack(ch))
    route = gpd.read_file(G / "channel.gpkg").geometry[0]
    km = np.arange(0, route.length, 40)
    ds_ = (950, 725)
    tr = from_bounds(*sb, *ds_)
    seed = np.full(ds_[::-1], -1.0)
    for d in km:
        p = route.interpolate(d)
        i, j = int((sb[3] - p.y) / -tr.e), int((p.x - sb[0]) / tr.a)
        if 0 <= i < ds_[1] and 0 <= j < ds_[0] and seed[i, j] < 0:
            seed[i, j] = d / 1000
    near = distance_transform_edt(seed < 0, return_distances=False, return_indices=True)
    along = gaussian_filter(seed[near[0], near[1]], 1.5)
    save("gl-along", np.rint(along * 6).clip(0, 255).astype("uint8"))
    routing = pd.read_csv(G / "tables/pilot_routing.csv")
    arrive = {k: [[0, 0]] + [[round(a, 2), round(b, 2)] for a, b in zip(v.km, v.arrival_minutes)] for k, v in routing.groupby("scenario")}

    out = gpd.read_file(gp, layer="lake_outlines_by_period")
    out = out[out.lake_id == "LS002"].sort_values("image_date")
    rings = []
    for t in out.itertuples():
        poly = max(getattr(t.geometry, "geoms", [t.geometry]), key=lambda q: q.area)
        rings.append({"year": int(str(t.image_date)[:4]), "ha": round(t.area_ha, 1), "ring": [uv(*q, frame) for q in poly.exterior.coords[:-1]]})
        print(rings[-1]["year"], rings[-1]["ha"], "main part", round(poly.area / 1e4, 1), "points", len(rings[-1]["ring"]))
    t = Transformer.from_crs(4326, UTM, always_xy=True)
    p = gpd.read_file(G / "places.gpkg").set_index("name").geometry
    towns = [[n, *uv(p[n].x, p[n].y, frame)] for n in ("Keylong", "Kaza", "Manali", "Sissu", "Losar", "Tabo", "Koksar") if n in p.index]
    b = gpd.read_file(gp, layer="buildings_in_path")
    print("buildings by source", b.columns.tolist(), len(b), b.reached_from.value_counts().to_dict())
    line_uv = [uv(q.x, q.y, frame) for q in (route.interpolate(d) for d in np.arange(0, min(route.length, 24000), 100))]
    save_json("gl-meta", {"dem": {"w": 430, "h": 292, "max": int(dem.max() - low), "min": int(dem.min() - low)}, "km": [258, 174.99], "patches": patches, "lakes": pts, "rings": rings,
                          "lake": uv(708480, 3600600, frame), "arrive": arrive, "towns": towns, "route": line_uv})


{"india": india, "kerala": kerala, "growth": growth, "plume": plume, "glof": glof}[sys.argv[2]]()
