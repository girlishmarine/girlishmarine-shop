#!/usr/bin/env python3
"""
Parse Shopee Mass Update Excel files (basic, media, sales, shipping) into clean JSON + CSV.
Uses Python stdlib (zipfile + xml.etree.ElementTree) to avoid openpyxl crashes on Shopee XML quirks.
"""

from __future__ import annotations

import csv
import glob
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_WEB_CATALOG = ROOT_DIR / "web" / "public" / "data" / "catalog.json"
OUT_SUPABASE_SEED = ROOT_DIR / "supabase" / "seed_catalog.json"
OUT_CLEAN_CSV = ROOT_DIR / "catalog_export_clean.csv"

NS = {"a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_to_index(col: str) -> int:
    idx = 0
    for ch in col:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx


def read_xlsx_rows(path: Path) -> list[dict[str, str]]:
    """Read Sheet1 of an .xlsx file into a list of {COL_LETTER: value} dicts (1-indexed rows skipped to match sheet order)."""
    with zipfile.ZipFile(path, "r") as z:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("a:si", NS):
                shared_strings.append("".join(t.text or "" for t in si.findall(".//a:t", NS)))

        sheet_root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rows: list[dict[str, str]] = []
        for row in sheet_root.findall(".//a:sheetData/a:row", NS):
            r_dict: dict[str, str] = {"_row": row.attrib.get("r", "")}
            for c in row.findall("a:c", NS):
                ref = "".join(ch for ch in c.attrib.get("r", "") if ch.isalpha())
                cell_type = c.attrib.get("t")
                v = c.find("a:v", NS)
                val = ""
                if v is not None and v.text is not None:
                    if cell_type == "s":
                        s_idx = int(v.text)
                        val = shared_strings[s_idx] if s_idx < len(shared_strings) else ""
                    else:
                        val = v.text
                else:
                    is_el = c.find("a:is", NS)
                    if is_el is not None:
                        val = "".join(t.text or "" for t in is_el.findall(".//a:t", NS))
                if val != "":
                    r_dict[ref] = val
            rows.append(r_dict)
        return rows


def find_latest_file(pattern: str) -> Path:
    matches = sorted(glob.glob(str(ROOT_DIR / pattern)))
    if not matches:
        raise FileNotFoundError(f"Could not find file matching {pattern} in {ROOT_DIR}")
    return Path(matches[-1])


def infer_category(name: str, shopee_cat: str) -> str:
    upper = name.upper()
    if "[ACCESSORIES]" in upper or "SLEEVE" in upper or "PLAYMAT" in upper or "BINDER" in upper or "TUBE" in upper or "[MANKA]" in upper:
        return "Accessories & Sleeves"
    if "[BADGE]" in upper or "[TOYS]" in upper or "BUILDING BLOCK" in upper:
        return "Badges & Merch"
    if "ONE PIECE" in upper:
        return "One Piece TCG"
    if "POKEMON" in upper or "PTCG" in upper:
        return "Pokemon PTCG"
    if "YU-GI-OH" in upper or "YGH" in upper:
        return "Yu-Gi-Oh! TCG"
    if "WEI" in upper and "SCHWARZ" in upper:
        return "Weiß Schwarz"
    if "[CLASSIC]" in upper:
        return "Classic Anime"
    if "UNION ARENA" in upper or "LYCEE" in upper or "GIRLISH MARINE" in upper or "NIKKE" in upper:
        return "Other Anime TCG"
    if "[DIY CARD]" in upper or "DIY" in upper:
        return "Other Anime TCG"
    if "Accessories" in shopee_cat or "Playmat" in shopee_cat:
        return "Accessories & Sleeves"
    return "Collectibles & Others"


def extract_code(name: str) -> str:
    # Matches codes like -W0415, -YGH0006, -YGH-0010, #123 at the end
    m = re.search(r"[-_\s]([A-Za-z]{1,5}-?\d{2,5}[A-Za-z]?)\s*$", name.strip())
    return m.group(1).upper() if m else ""


def extract_tags(name: str) -> list[str]:
    seen = set()
    tags = []
    for raw in re.findall(r"\[([^\]]+)\]", name):
        t = raw.strip()
        key = t.lower()
        if t and key not in seen:
            seen.add(key)
            tags.append(t)
    return tags


def clean_description(desc: str) -> tuple[str, list[str]]:
    extra_imgs: list[str] = []
    lines: list[str] = []
    for line in desc.splitlines():
        stripped = line.strip()
        if re.match(r"^https?://cf\.shopee\.com\.my/file/\S+$", stripped):
            extra_imgs.append(stripped)
        else:
            lines.append(line)
    cleaned = "\n".join(lines).strip()
    return cleaned, extra_imgs


def detect_nsfw(name: str, desc: str) -> bool:
    combined = f"{name}\n{desc}".lower()
    if "not nsfw" in combined:
        return False
    keywords = ["nsfw", "r18", "18+", "mild spicy", "coution! nsfw", "caution! nsfw"]
    return any(k in combined for k in keywords)


def to_float(val: str | None, default: float = 0.0) -> float:
    if not val:
        return default
    try:
        return round(float(val), 2)
    except ValueError:
        return default


def to_int(val: str | None, default: int = 0) -> int:
    if not val:
        return default
    try:
        return max(0, int(float(val)))
    except ValueError:
        return default


def main() -> None:
    basic_path = find_latest_file("mass_update_basic_info_*.xlsx")
    media_path = find_latest_file("mass_update_media_info_*.xlsx")
    sales_path = find_latest_file("mass_update_sales_info_*.xlsx")
    shipping_path = find_latest_file("mass_update_shipping_info_*.xlsx")

    print(f"Reading:\n  basic:    {basic_path.name}\n  media:    {media_path.name}\n  sales:    {sales_path.name}\n  shipping: {shipping_path.name}")

    basic_rows = read_xlsx_rows(basic_path)
    media_rows = read_xlsx_rows(media_path)
    sales_rows = read_xlsx_rows(sales_path)
    shipping_rows = read_xlsx_rows(shipping_path)

    # 1. Index basic info by product_id (preserving order)
    products: dict[str, dict[str, Any]] = {}
    product_order: list[str] = []

    for r in basic_rows:
        rnum = int(r.get("_row", "0") or 0)
        if rnum < 7:
            continue
        pid = r.get("A", "").strip()
        if not pid:
            continue
        name = r.get("C", "").strip()
        raw_desc = r.get("D", "")
        cleaned_desc, desc_imgs = clean_description(raw_desc)
        products[pid] = {
            "id": pid,
            "parent_sku": r.get("B", "").strip(),
            "code": extract_code(name),
            "name": name,
            "description": cleaned_desc,
            "category": "",
            "shopee_category": "",
            "tags": extract_tags(name),
            "is_nsfw": detect_nsfw(name, raw_desc),
            "cover_image": "",
            "images": [],
            "desc_images": desc_imgs,
            "variation_label": "",
            "option_images": {},
            "variants": [],
            "is_active": True,
        }
        product_order.append(pid)

    # 2. Merge media info
    header_row_media = next((r for r in media_rows if r.get("_row") == "1"), {})
    # Build ordered list of (option_name_col, option_img_col) pairs from row 1 keys
    opt_name_cols: dict[int, str] = {}
    opt_img_cols: dict[int, str] = {}
    for col, key in header_row_media.items():
        if col == "_row":
            continue
        m_name = re.match(r"et_title_option_(\d+)_for_variation_1$", key)
        m_img = re.match(r"et_title_option_image_(\d+)_for_variation_1$", key)
        if m_name:
            opt_name_cols[int(m_name.group(1))] = col
        elif m_img:
            opt_img_cols[int(m_img.group(1))] = col

    for r in media_rows:
        rnum = int(r.get("_row", "0") or 0)
        if rnum < 7:
            continue
        pid = r.get("A", "").strip()
        if pid not in products:
            continue
        p = products[pid]
        p["shopee_category"] = r.get("D", "").strip()
        p["category"] = infer_category(p["name"], p["shopee_category"])

        cover = r.get("E", "").strip()
        gallery: list[str] = []
        for col in ["E", "F", "G", "H", "I", "J", "K", "L", "M"]:
            u = r.get(col, "").strip()
            if u.startswith("http") and u not in gallery:
                gallery.append(u)
        for u in p["desc_images"]:
            if u not in gallery:
                gallery.append(u)

        p["cover_image"] = cover or (gallery[0] if gallery else "")
        p["images"] = gallery
        p["variation_label"] = r.get("P", "").strip()

        opt_map: dict[str, str] = {}
        for idx, ncol in opt_name_cols.items():
            oname = r.get(ncol, "").strip()
            icol = opt_img_cols.get(idx)
            oimg = r.get(icol, "").strip() if icol else ""
            if oname and oimg.startswith("http"):
                opt_map[oname.lower()] = oimg
        p["option_images"] = opt_map

    # 3. Index shipping info by (product_id, variation_id)
    shipping_map: dict[tuple[str, str], dict[str, float]] = {}
    for r in shipping_rows:
        rnum = int(r.get("_row", "0") or 0)
        if rnum < 7:
            continue
        pid = r.get("A", "").strip()
        vid = r.get("D", "").strip()
        if not pid:
            continue
        shipping_map[(pid, vid)] = {
            "weight_kg": to_float(r.get("F"), 0.05),
            "length_cm": to_float(r.get("G"), 10.0),
            "width_cm": to_float(r.get("H"), 10.0),
            "height_cm": to_float(r.get("I"), 2.0),
        }

    # 4. Merge sales info (variants, pricing, stock)
    for r in sales_rows:
        rnum = int(r.get("_row", "0") or 0)
        if rnum < 7:
            continue
        pid = r.get("A", "").strip()
        if pid not in products:
            continue
        p = products[pid]
        vid = r.get("C", "").strip() or f"{pid}-default"
        vname = r.get("D", "").strip() or "Standard"
        sku = r.get("F", "").strip() or r.get("E", "").strip() or p["code"] or vid
        price_myr = to_float(r.get("G"), 0.0)
        price_sg = to_float(r.get("I"), 0.0)
        stock = to_int(r.get("L"), 0)

        # Resolve variant image
        vimg = ""
        opt_map = p["option_images"]
        if vname.lower() in opt_map:
            vimg = opt_map[vname.lower()]
        elif "," in vname:
            first_opt = vname.split(",")[0].strip().lower()
            vimg = opt_map.get(first_opt, "")

        ship = shipping_map.get((pid, vid), {"weight_kg": 0.05})
        p["variants"].append(
            {
                "id": vid,
                "name": vname,
                "sku": sku,
                "price_myr": price_myr,
                "price_sg": price_sg if price_sg > 0 else round(price_myr / 3.3, 2),
                "stock": stock,
                "weight_kg": ship.get("weight_kg", 0.05),
                "image": vimg or p["cover_image"],
            }
        )

    # 5. Finalize product summary fields
    catalog: list[dict[str, Any]] = []
    cat_counts = Counter()
    total_variants = 0
    in_stock_products = 0
    in_stock_variants = 0

    for idx, pid in enumerate(product_order):
        p = products[pid]
        if not p["category"]:
            p["category"] = infer_category(p["name"], p["shopee_category"])
        if not p["variants"]:
            continue
        prices = [v["price_myr"] for v in p["variants"]]
        prices_sg = [v["price_sg"] for v in p["variants"]]
        total_stock = sum(v["stock"] for v in p["variants"])
        if total_stock > 0:
            in_stock_products += 1
        in_stock_variants += sum(1 for v in p["variants"] if v["stock"] > 0)
        total_variants += len(p["variants"])
        cat_counts[p["category"]] += 1

        # Clean temporary helper keys
        p.pop("option_images", None)
        p.pop("desc_images", None)
        p["min_price_myr"] = min(prices)
        p["max_price_myr"] = max(prices)
        p["min_price_sg"] = min(prices_sg)
        p["total_stock"] = total_stock
        p["sort_order"] = idx
        catalog.append(p)

    # Write JSON outputs
    OUT_WEB_CATALOG.parent.mkdir(parents=True, exist_ok=True)
    OUT_SUPABASE_SEED.parent.mkdir(parents=True, exist_ok=True)

    payload = {
        "generated_at": "2026-12-24",
        "source": "Shopee Mass Export",
        "stats": {
            "products": len(catalog),
            "variants": total_variants,
            "in_stock_products": in_stock_products,
            "in_stock_variants": in_stock_variants,
            "categories": dict(cat_counts.most_common()),
        },
        "products": catalog,
    }

    OUT_WEB_CATALOG.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT_SUPABASE_SEED.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    # Write flat CSV for easy Excel editing / re-import
    with OUT_CLEAN_CSV.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "product_id",
                "variant_id",
                "code",
                "category",
                "product_name",
                "variant_name",
                "sku",
                "price_myr",
                "price_sg",
                "stock",
                "is_nsfw",
                "weight_kg",
                "cover_image",
            ]
        )
        for p in catalog:
            for v in p["variants"]:
                writer.writerow(
                    [
                        p["id"],
                        v["id"],
                        p["code"],
                        p["category"],
                        p["name"],
                        v["name"],
                        v["sku"],
                        f"{v['price_myr']:.2f}",
                        f"{v['price_sg']:.2f}",
                        v["stock"],
                        "TRUE" if p["is_nsfw"] else "FALSE",
                        v["weight_kg"],
                        v["image"] or p["cover_image"],
                    ]
                )

    print(f"\nDone! Parsed {len(catalog)} products, {total_variants} variants.")
    print(f"In-stock products: {in_stock_products}, In-stock SKUs: {in_stock_variants}")
    print("Categories:")
    for c, n in cat_counts.most_common():
        print(f"  - {c}: {n}")
    print(f"\nOutputs:")
    print(f"  - {OUT_WEB_CATALOG} ({OUT_WEB_CATALOG.stat().st_size / 1024:.1f} KB)")
    print(f"  - {OUT_SUPABASE_SEED}")
    print(f"  - {OUT_CLEAN_CSV}")


if __name__ == "__main__":
    main()
