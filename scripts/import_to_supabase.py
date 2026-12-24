#!/usr/bin/env python3
"""
Import parsed supabase/seed_catalog.json into your live Supabase project using PostgREST.

Usage:
  $env:SUPABASE_URL="https://xxxx.supabase.co"
  $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
  python scripts/import_to_supabase.py

Never commit SUPABASE_SERVICE_ROLE_KEY to Git!
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SEED_PATH = ROOT_DIR / "supabase" / "seed_catalog.json"


def post_batch(url: str, api_key: str, table: str, rows: list[dict]) -> None:
    endpoint = f"{url.rstrip('/')}/rest/v1/{table}?on_conflict=id"
    body = json.dumps(rows, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=body,
        method="POST",
        headers={
            "apikey": api_key,
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            if resp.status not in (200, 201, 204):
                raise RuntimeError(f"Unexpected status {resp.status}")
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {err.code} on {table}: {detail}") from err


def chunked(items: list, size: int):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def main() -> None:
    url = os.environ.get("SUPABASE_URL", "").strip()
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        print("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.")
        print('PowerShell example:\n  $env:SUPABASE_URL="https://xxx.supabase.co"\n  $env:SUPABASE_SERVICE_ROLE_KEY="your-service-role-key"\n  python scripts/import_to_supabase.py')
        sys.exit(1)

    if not SEED_PATH.exists():
        print("Run scripts/parse_shopee_excel.py first to generate supabase/seed_catalog.json")
        sys.exit(1)

    data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    products_rows = []
    variants_rows = []

    for p in data["products"]:
        products_rows.append(
            {
                "id": p["id"],
                "parent_sku": p.get("parent_sku", ""),
                "code": p.get("code", ""),
                "name": p["name"],
                "description": p.get("description", ""),
                "category": p.get("category", "Collectibles & Others"),
                "tags": p.get("tags", []),
                "is_nsfw": bool(p.get("is_nsfw", False)),
                "cover_image": p.get("cover_image", ""),
                "images": p.get("images", []),
                "variation_label": p.get("variation_label", ""),
                "sort_order": int(p.get("sort_order", 0)),
                "is_active": True,
            }
        )
        for v in p.get("variants", []):
            variants_rows.append(
                {
                    "id": v["id"],
                    "product_id": p["id"],
                    "name": v["name"],
                    "sku": v.get("sku", ""),
                    "price_myr": float(v["price_myr"]),
                    "price_sg": float(v["price_sg"]),
                    "stock": int(v["stock"]),
                    "weight_kg": float(v.get("weight_kg", 0.05)),
                    "image": v.get("image", ""),
                }
            )

    print(f"Upserting {len(products_rows)} products...")
    for idx, batch in enumerate(chunked(products_rows, 200), 1):
        post_batch(url, key, "products", batch)
        print(f"  products batch {idx} OK ({len(batch)} rows)")

    print(f"Upserting {len(variants_rows)} variants...")
    for idx, batch in enumerate(chunked(variants_rows, 250), 1):
        post_batch(url, key, "product_variants", batch)
        print(f"  variants batch {idx} OK ({len(batch)} rows)")

    print("Import complete!")


if __name__ == "__main__":
    main()
