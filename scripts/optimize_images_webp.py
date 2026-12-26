#!/usr/bin/env python3
"""
Compress backup_images/ (1.1 GB raw Shopee JPEGs) into crisp 900px WebP files (~150 MB total)
inside backup_images_webp/, ready to upload to free Cloudflare R2 (10 GB free) or Supabase Storage (1 GB free).

Usage:
  python scripts/optimize_images_webp.py
"""

from __future__ import annotations

import concurrent.futures
from pathlib import Path
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT_DIR / "backup_images"
OUT_DIR = ROOT_DIR / "backup_images_webp"
MAX_DIM = 900
QUALITY = 82


def convert_one(src: Path) -> tuple[str, int, int]:
    dest = OUT_DIR / f"{src.stem}.webp"
    if dest.exists() and dest.stat().st_size > 0:
        return ("skipped", src.stat().st_size, dest.stat().st_size)
    try:
        with Image.open(src) as im:
            im = im.convert("RGB")
            im.thumbnail((MAX_DIM, MAX_DIM), Image.Resampling.LANCZOS)
            im.save(dest, "WEBP", quality=QUALITY, method=4)
        return ("ok", src.stat().st_size, dest.stat().st_size)
    except Exception:
        return ("failed", src.stat().st_size, 0)


def main() -> None:
    if not SRC_DIR.exists():
        print("backup_images/ not found. Run scripts/backup_images.py first.")
        return
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    files = [f for f in SRC_DIR.iterdir() if f.is_file() and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")]
    print(f"Converting {len(files)} images to {MAX_DIM}px WebP (q={QUALITY}) -> {OUT_DIR}")

    ok = skipped = failed = 0
    in_bytes = out_bytes = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for i, (st, ib, ob) in enumerate(pool.map(convert_one, files), 1):
            in_bytes += ib
            out_bytes += ob
            if st == "ok":
                ok += 1
            elif st == "skipped":
                skipped += 1
            else:
                failed += 1
            if i % 300 == 0 or i == len(files):
                print(
                    f"Progress: {i}/{len(files)} | ok={ok} skipped={skipped} failed={failed} | "
                    f"{in_bytes/1024/1024:.1f} MB -> {out_bytes/1024/1024:.1f} MB"
                )
    print(f"Done! Reduced {in_bytes/1024/1024:.1f} MB -> {out_bytes/1024/1024:.1f} MB ({100 - (out_bytes/max(1,in_bytes))*100:.1f}% smaller)")


if __name__ == "__main__":
    main()
