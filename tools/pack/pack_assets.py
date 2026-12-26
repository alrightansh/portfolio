"""Shrinks the map stops' files for the web, losslessly. Run from the repo root after the stop builds:

    python3 tools/pack/pack_assets.py

- PNG data layers -> lossless WebP (pixel-identical, checked here), about a third smaller.
- Normal maps and the flood photo -> WebP quality 90, about a third smaller than the JPEGs.
- The LiDAR points and the Himachal elevation -> .pack: zigzag deltas split into byte planes, then gzip.
  Decoded in a worker by src/scripts/unpack.js; the round trip is checked here.

Pack layout (all planes length n, gzip over the whole):
  points  u8 planes: dx lo, mid, hi; dy lo, mid, hi; dz lo, mid, hi; code; r; g; b    (deltas in scan order)
  dem     u8 planes: lo, hi of the zigzag delta along each row (the first sample of a row against 0)
"""
import gzip, json, os, sys
import numpy as np
from PIL import Image

def zz(d): return ((d << 1) ^ (d >> 31)).astype(np.uint32)
def unzz(z): return ((z >> 1).astype(np.int64) ^ -(z & 1).astype(np.int64))

def webp(src, lossless, q=90):
    out = src.rsplit(".", 1)[0] + ".webp"
    im = Image.open(src)
    if lossless:
        im.save(out, "WEBP", lossless=True, quality=100, method=6)
        assert np.array_equal(np.array(Image.open(out).convert(im.mode)), np.array(im)), f"{out}: not lossless"
    else:
        im.save(out, "WEBP", quality=q, method=6)
    print(f"{out}: {os.path.getsize(src) / 1e6:.2f} -> {os.path.getsize(out) / 1e6:.2f} MB")

def pack_points(src, n, out):
    b = np.fromfile(src, dtype=np.uint8)
    assert b.size == 10 * n, src
    xyz = b[:6 * n].view(np.uint16).reshape(3, n).astype(np.int32)
    z = zz(np.diff(xyz, axis=1, prepend=0))
    assert z.max() < 1 << 24
    planes = [((z[k] >> s) & 255).astype(np.uint8) for k in range(3) for s in (0, 8, 16)]
    data = b"".join(p.tobytes() for p in planes) + b[6 * n:].tobytes()
    open(out, "wb").write(gzip.compress(data, 9, mtime=0))
    # round trip
    u = np.frombuffer(gzip.decompress(open(out, "rb").read()), dtype=np.uint8)
    back = np.stack([np.cumsum(unzz(u[(3 * k) * n:(3 * k + 1) * n].astype(np.uint32) | u[(3 * k + 1) * n:(3 * k + 2) * n].astype(np.uint32) << 8
                     | u[(3 * k + 2) * n:(3 * k + 3) * n].astype(np.uint32) << 16)) for k in range(3)]).astype(np.uint16)
    assert np.array_equal(back, xyz.astype(np.uint16)) and np.array_equal(u[9 * n:], b[6 * n:]), out
    print(f"{out}: {b.size / 1e6:.2f} -> {os.path.getsize(out) / 1e6:.2f} MB")

def pack_dem(src, w, h, out):
    a = np.fromfile(src, dtype=np.uint16)
    assert a.size == w * h, src
    z = zz(np.diff(a.reshape(h, w).astype(np.int32), axis=1, prepend=0)).ravel()
    assert z.max() < 1 << 16
    open(out, "wb").write(gzip.compress((z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes(), 9, mtime=0))
    u = np.frombuffer(gzip.decompress(open(out, "rb").read()), dtype=np.uint8)
    back = np.cumsum(unzz((u[:w * h].astype(np.uint32) | u[w * h:].astype(np.uint32) << 8).reshape(h, w)), axis=1)
    assert np.array_equal(back.ravel().astype(np.uint16), a), out
    print(f"{out}: {a.nbytes / 1e6:.2f} -> {os.path.getsize(out) / 1e6:.2f} MB")

if __name__ == "__main__":
    pub = "public"
    for d, names in {"himachal": None, "research": ["neugal-mask.png", "world-land.png"], "energy": ["ni-mask-v2.png", "ni-hot-v2.png"]}.items():
        files = names or sorted(f for f in os.listdir(f"{pub}/{d}") if f.endswith(".png"))
        for f in files: webp(f"{pub}/{d}/{f}", True)
    for f in ["himachal/hp-normal-v2.jpg", "himachal/hp-normal-2k-v2.jpg", "himachal/hp-flood-v2.jpg", "himachal/hp-flood-sm-v2.jpg",
              "research/neugal-normal-v2.jpg", "energy/ni-normal-v2.jpg"]:
        webp(f"{pub}/{f}", False)
    lm = json.load(open(f"{pub}/lidar/li-meta-v1.json"))
    pack_points(f"{pub}/lidar/li-points-v1.bin", lm["n"], f"{pub}/lidar/li-points-v1.pack")
    pack_points(f"{pub}/lidar/li-points-sm-v1.bin", lm["nSm"], f"{pub}/lidar/li-points-sm-v1.pack")
    hm = json.load(open(f"{pub}/himachal/hp-meta-v2.json"))["dem"]
    pack_dem(f"{pub}/himachal/hp-dem-v2.bin", hm["w"], hm["h"], f"{pub}/himachal/hp-dem-v2.pack")
