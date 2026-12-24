#!/usr/bin/env python3
"""
Backup all Shopee CDN product images referenced in web/public/data/catalog.json
to a local backup_images/ folder so your product photos stay safe even if Shopee deletes them.

Usage:
  python scripts/backup_images.py                  # download all images (resumable)
  python scripts/backup_images.py --limit 20       # test on first 20 images
  python scripts/backup_images.py --workers 12     # adjust concurrency
  python scripts/backup_images.py --rewrite-base https://img.yourdomain.com/products
                                                   # rewrite catalog.json URLs after uploading backup_images/ to R2/Storage
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT_DIR / "web" / "public" / "data" / "catalog.json"
SEED_PATH = ROOT_DIR / "supabase" / "seed_catalog.json"
BACKUP_DIR = ROOT_DIR / "backup_images"


def url_to_filename(url: str) -> str:
    slug = url.rstrip("/").split("/")[-1].split("?")[0]
    if not slug.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
        slug += ".jpg"
    return slug


def collect_urls(catalog_data: dict) -> list[str]:
    urls: list[str] = []
    seen: set[str] = set()
    for p in catalog_data.get("products", []):
        candidates = [p.get("cover_image", "")] + list(p.get("images", []))
        for v in p.get("variants", []):
            candidates.append(v.get("image", ""))
        for u in candidates:
            if isinstance(u, str) and u.startswith("http") and u not in seen:
                seen.add(u)
                urls.append(u)
    return urls


def download_one(url: str, out_dir: Path) -> tuple[str, str]:
    fname = url_to_filename(url)
    dest = out_dir / fname
    if dest.exists() and dest.stat().st_size > 0:
        return ("skipped", fname)

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = resp.read()
        if not data:
            return ("failed", f"{url} (empty)")
        tmp = dest.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(dest)
        return ("downloaded", fname)
    except Exception as exc:
        return ("failed", f"{url} ({exc})")


def rewrite_urls(base_url: str) -> None:
    base = base_url.rstrip("/")
    for path in (CATALOG_PATH, SEED_PATH):
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        for p in data.get("products", []):
            if p.get("cover_image", "").startswith("http"):
                p["cover_image"] = f"{base}/{url_to_filename(p['cover_image'])}"
            p["images"] = [
                f"{base}/{url_to_filename(u)}" if u.startswith("http") else u
                for u in p.get("images", [])
            ]
            for v in p.get("variants", []):
                if v.get("image", "").startswith("http"):
                    v["image"] = f"{base}/{url_to_filename(v['image'])}"
        path.write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":") if path == CATALOG_PATH else None, indent=None if path == CATALOG_PATH else 2),
            encoding="utf-8",
        )
        print(f"Rewrote image URLs in {path} -> {base}/<filename>")


def main() -> None:
    parser = argparse.ArgumentParser(description="Backup Shopee product images locally.")
    parser.add_argument("--workers", type=int, default=10, help="Parallel download threads (default: 10)")
    parser.add_argument("--limit", type=int, default=0, help="Download only first N images (for testing)")
    parser.add_argument("--rewrite-base", type=str, default="", help="Rewrite catalog URLs to your own CDN/R2/Storage base URL")
    args = parser.parse_args()

    if not CATALOG_PATH.exists():
        print("Error: web/public/data/catalog.json not found. Run scripts/parse_shopee_excel.py first.")
        sys.exit(1)

    if args.rewrite_base:
        rewrite_urls(args.rewrite_base)
        return

    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    urls = collect_urls(data)
    if args.limit > 0:
        urls = urls[: args.limit]

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Total unique image URLs to back up: {len(urls)} -> {BACKUP_DIR}")

    stats = {"downloaded": 0, "skipped": 0, "failed": 0}
    failures: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futs = [pool.submit(download_one, u, BACKUP_DIR) for u in urls]
        for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            status, detail = fut.result()
            stats[status] += 1
            if status == "failed":
                failures.append(detail)
            if i % 100 == 0 or i == len(urls):
                print(
                    f"Progress: {i}/{len(urls)} | downloaded={stats['downloaded']} skipped={stats['skipped']} failed={stats['failed']}"
                )

    if failures:
        fail_log = BACKUP_DIR / "_failed_urls.txt"
        fail_log.write_text("\n".join(failures), encoding="utf-8")
        print(f"Saved {len(failures)} failed URLs to {fail_log}")

    print("Backup complete!")


if __name__ == "__main__":
    main()
