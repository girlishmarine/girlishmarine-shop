#!/usr/bin/env python3
"""
Rewrite all Shopee catalog product names & descriptions for the new brand:
  "Dino Waifu TCG Card Shop"
while preserving 100% of product codes and enforcing Shopee MY listing compliance:
  - Zero off-platform redirects (Discord, website URLs, social handles)
  - Zero counterfeit/replica phrasing ("99% as original", "not official", "DIY custom")
  - Zero adult/NSFW/suggestive keywords (NSFW items separated to excluded sheet)
  - Reduced trademark/IP exposure in titles & descriptions (neutral collector series themes)
  - Strict Shopee field lengths: Name 20-120 chars, Desc 20-3000 chars, Var1 <= 14, Opt1 <= 20
  - Outputs ready-to-paste Shopee Mass Upload Excel files + full side-by-side audit workbook.
"""

from __future__ import annotations

import glob
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

ROOT_DIR = Path(__file__).resolve().parent.parent
NS = {"a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

OUT_SAFE_INSTOCK = ROOT_DIR / "dino_waifu_shopee_upload_SAFE_INSTOCK.xlsx"
OUT_ALL_SAFE = ROOT_DIR / "dino_waifu_shopee_upload_ALL_SAFE.xlsx"
OUT_AUDIT_REPORT = ROOT_DIR / "dino_waifu_compliance_audit_report.xlsx"

BRAND_SHORT = "Dino Waifu TCG"
BRAND_FULL = "Dino Waifu TCG Card Shop"


def read_xlsx_rows(path: Path, sheet_xml: str = "xl/worksheets/sheet1.xml") -> list[dict[str, str]]:
    with zipfile.ZipFile(path, "r") as z:
        ss: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("a:si", NS):
                ss.append("".join(t.text or "" for t in si.findall(".//a:t", NS)))

        root = ET.fromstring(z.read(sheet_xml))
        rows: list[dict[str, str]] = []
        for row in root.findall(".//a:sheetData/a:row", NS):
            r_dict: dict[str, str] = {"_row": row.attrib.get("r", "")}
            for c in row.findall("a:c", NS):
                ref = "".join(ch for ch in c.attrib.get("r", "") if ch.isalpha())
                t = c.attrib.get("t")
                v = c.find("a:v", NS)
                val = ""
                if v is not None and v.text is not None:
                    val = ss[int(v.text)] if t == "s" and int(v.text) < len(ss) else v.text
                else:
                    is_el = c.find("a:is", NS)
                    if is_el is not None:
                        val = "".join(x.text or "" for x in is_el.findall(".//a:t", NS))
                if val != "":
                    r_dict[ref] = val
            rows.append(r_dict)
        return rows


def find_latest(pattern: str) -> Path:
    matches = sorted(glob.glob(str(ROOT_DIR / pattern)))
    if not matches:
        raise FileNotFoundError(f"Missing {pattern}")
    return Path(matches[-1])


# ---------------------------------------------------------------------------
# Code & Attribute Extraction
# ---------------------------------------------------------------------------
CODE_PATTERNS = [
    # e.g. W0424-EX1-EX2, W0424-EX-1, W0426-427, W0118-3, W0416 ex1, W0156-B, W0415, W00223
    re.compile(r"(?:^|[-_\s])(W\d{3,5}(?:[-_\s]?(?:EX[-]?\d+(?:-EX[-]?\d+)?|V\d+|\d{1,4}|[A-Z]))?)(?:\s+\d+\s*PCS|\s*$)", re.I),
    # e.g. YGH0006, YGH-0010, YGH-0001
    re.compile(r"(?:^|[-_\s])(YGH[-]?\d{2,5}(?:[-_]?[A-Z0-9]+)?)(?:\s*$|\s+)", re.I),
    # e.g. p2YU0016-0022, YU0008-0015, SD0024-SD0026, SL0053
    re.compile(r"(?:^|[-_\s])((?:p\d+)?(?:YU|SD|SL|OP|PKM|WS|UA|BG|AC|MK)\d{2,5}(?:[-_](?:(?:SD|YU|SL)?\d{2,5}|[A-Z0-9]+))?)(?:\s*$|\s+)", re.I),
    # Generic trailing code like -A0123, -K001, -M123B
    re.compile(r"[-_\s]([A-Z]{1,4}[-]?\d{3,5}(?:[-_]?[A-Z0-9]{1,4})?)\s*$", re.I),
]


def extract_product_code(name: str, parent_sku: str, variant_skus: list[str]) -> str:
    clean = name.strip()
    for pat in CODE_PATTERNS:
        m = pat.search(clean)
        if m:
            code = re.sub(r"\s+", "-", m.group(1).strip()).upper()
            return code
    if parent_sku and not parent_sku.isdigit():
        return parent_sku.strip().upper()
    for s in variant_skus:
        if s and not s.isdigit() and len(s) <= 24:
            return s.strip().upper()
    return ""


def extract_pcs(name: str, desc: str) -> str:
    combined = f"{name}\n{desc}"
    m = re.search(r"\b(\d{1,3}(?:\s*[-/~]\s*\d{1,3}){0,3})\s*PCS\b", combined, re.I)
    if m:
        val = re.sub(r"\s+", "", m.group(1))
        return f"{val}PCS"
    m2 = re.search(r"\b(\d{1,3})\s*cards?\b", combined, re.I)
    if m2:
        return f"{m2.group(1)}PCS"
    return ""


def extract_badge_size(name: str) -> str:
    m = re.search(r"\b(\d{2})\s*mm\b", name, re.I)
    return f"{m.group(1)}mm" if m else ""


# ---------------------------------------------------------------------------
# Compliance Classification
# ---------------------------------------------------------------------------
DUMMY_KEYWORDS = [
    "do not order",
    "dontplace order",
    "dont place order",
    "reserved do not",
    "reserved only",
    "free gift song for you",
    "[services][reserved",
    "[service][reserved",
]

NSFW_STRICT_KEYWORDS = [
    "nsfw",
    "r18",
    "r-18",
    "18+",
    "mild spicy",
    "spicy",
    "coution! nsfw",
    "caution! nsfw",
    "nude",
    "hentai",
    "ecchi",
    " xxx",
    "xxx ",
    "lewd",
    "uncensored only",
    "big lamp",
    "大灯",
    "voluptuous",
    "有容",
    "temptation of the health room",
    "女神炮弹",
    "uns series",
    "hot spring",
    "女汤",
    "bikini",
    "bunny girl",
    "兔女郎",
    "lingerie",
    "swimsuit",
    "maid seduc",
    "breast",
    "boob",
    "busty",
    "oppai",
    "nipple",
    "naked",
    "strip",
    "erotic",
    "sexy",
    "18禁",
    "福利",
    "绅士",
    "露点",
    "无码",
    "去衣",
    "爆衣",
    "透视",
    "情趣",
]


def classify_listing(name: str, desc: str, total_stock: int) -> tuple[str, str]:
    nl = name.lower()
    combined = f"{name}\n{desc}".lower()

    for kw in DUMMY_KEYWORDS:
        if kw in nl:
            return ("EXCLUDED_DUMMY", f"Placeholder/service/free-gift listing ('{kw}')")

    # Check explicit NSFW / suggestive signals
    # Note: ignore the boilerplate line "the uncensored card photo could request at discord"
    desc_no_boilerplate = re.sub(
        r"the\s+uncensored\s+card\s+photo\s+could\s+(request\s+at\s+discord|see\s+at\s+official\s+web\s*site)",
        "",
        combined,
        flags=re.I,
    )
    desc_no_boilerplate = desc_no_boilerplate.replace("normal bikini only not nsfw", "bikini")

    hit_nsfw = [kw.strip() for kw in NSFW_STRICT_KEYWORDS if kw in desc_no_boilerplate]
    if hit_nsfw:
        return ("EXCLUDED_NSFW", f"Adult/suggestive risk ({', '.join(hit_nsfw[:3])}) — keep on own website")

    if total_stock <= 0:
        return ("SAFE_OUTOFSTOCK", "Compliant text; currently 0 stock")

    return ("SAFE_INSTOCK", "Compliant & ready to upload")


# ---------------------------------------------------------------------------
# Brand / Trademark & Keyword Sanitizer
# ---------------------------------------------------------------------------
SERIES_THEME_MAP = [
    ("One Piece TCG", "Ocean Adventure Art Series"),
    ("Pokemon PTCG", "Monster Trainer Art Series"),
    ("Yu-Gi-Oh! TCG", "Duelist Magic Art Series"),
    ("Weiß Schwarz", "Anime Stage Foil Series"),
    ("Classic Anime", "Classic Anime Art Series"),
    ("Other Anime TCG", "Fantasy Arena Art Series"),
    ("Accessories & Sleeves", "TCG Protective Accessories"),
    ("Badges & Merch", "Anime Hobby Merch"),
    ("Collectibles & Others", "Anime Collector Series"),
]
SERIES_THEME_DICT = dict(SERIES_THEME_MAP)

# Trademarks, IP names, studio names, and risky words to strip from titles/descriptions
STRIP_PHRASES = [
    # Boilerplate / spam / counterfeit
    r"\[[^\]]*\]",  # all bracket tags like [DIY CARD], [One Piece TCG], [JD], [CLASSIC]
    r"\(HARGA BORONG buy with \$0\)",
    r"buy\s+with\s+\$0",
    r"DIY\s+custom\s+ANIME\s+card",
    r"DIY\s+custom",
    r"\bDIY\b",
    r"\bcustom\s+made\b",
    r"\bnot\s+official\b",
    r"\b99%\s+as\s+original\b",
    r"\breplica\b",
    r"\bproxy\b",
    r"\bbootleg\b",
    r"\bfake\b",
    r"\buncensored\b",
    r"\bnsfw\b",
    r"\br18\b",
    r"\b18\+\b",
    r"\bxxx\b",
    r"\buns\s+series\b",
    r"\bmild\s+spicy\b",
    r"\bdiscord\S*",
    r"https?://\S+",
    # Official TCG & Anime IP Trademarks (EN + ZH)
    r"\bOne\s*Piece\b",
    r"\bOPCG\b",
    r"\bOPTCG\b",
    r"\bPok[eé]mon\b",
    r"\bPTCG\b",
    r"\bYu-?Gi-?Oh!?\b",
    r"\bWei[ßs]\s*Schwarz(?:\s*Blau)?\b",
    r"\bUnion\s*Arena\b",
    r"\bLycee\s*Overture\b",
    r"\bNaruto\b",
    r"\bBleach\b",
    r"\bDragon\s*Ball\b",
    r"\bHololive\b",
    r"\bGenshin(?:\s*Impact)?\b",
    r"\bHonkai(?:\s*Star\s*Rail)?\b",
    r"\bWuthering\s*Waves\b",
    r"\bBlue\s*Archive\b",
    r"\bAzur\s*Lane\b",
    r"\bNikke\b",
    r"\bAttack\s*on\s*Titan\b",
    r"\bDemon\s*Slayer\b",
    r"\bJujutsu\s*Kaisen\b",
    r"\bOshi\s*no\s*Ko\b",
    r"\bRe:?Zero\b",
    r"\bDarling\s*in\s*the\s*Franxx\b",
    r"\bDate\s*A\s*Live\b",
    r"\bTo\s*Love(?:\s*Ru)?\b",
    r"\bPuella\s*Magi\s*Madoka\s*Magica\b",
    r"\bMadoka\s*Kaname\b",
    r"\bFrieren(?::\s*Beyond\s*Journey'?s\s*End)?\b",
    r"\bEvangelion\b",
    r"\bEVA\b",
    r"\bSailor\s*Moon\b",
    r"\bDigimon\b",
    r"\bSpy\s*x\s*Family\b",
    r"\bChainsaw\s*Man\b",
    r"\bFate/?Grand\s*Order\b",
    r"\bFGO\b",
    r"\bSword\s*Art\s*Online\b",
    r"\bSAO\b",
    r"\bMy\s*Hero\s*Academia\b",
    r"\bFairy\s*Tail\b",
    r"\bGoddess\s*of\s*Victory\b",
    r"\bZenless\s*Zone\s*Zero\b",
    r"\bBocchi\s*the\s*Rock\b",
    r"\bKonosuba\b",
    r"\bOverlord\b",
    r"\bNier\s*Automata\b",
    r"\bStreet\s*Fighter\b",
    r"\bFinal\s*Fantasy\b",
    r"\bPersona\s*\d?\b",
    r"\bTouhou\b",
    r"\bVocaloid\b",
    r"\bHatsune\s*Miku\b",
    r"\bMcDonald'?s?\b",
    r"\bDonald\b",
    r"\bMD\s+girl\b",
    r"\bBOA\b",
    r"\bNami\b",
    r"\bRobin\b",
    r"\bYamato\b",
    r"\bUta\b",
    r"\bVivi\b",
    r"\bLuffy\b",
    r"\bZoro\b",
    r"\bCynthia'?s?\b",
    r"\bLillie\b",
    r"\bLilie\b",
    r"\bMisty\b",
    r"\bPikachu\b",
    r"\bCharizard\b",
    r"\bTsunade\b",
    r"\bHinata\b",
    r"\bSakura\b",
    r"\bKurumi\b",
    r"\bRem\b",
    r"\bEmilia\b",
    r"\bAsuka\s*Langley\s*Soryu\b",
    r"\bAsuka\b",
    r"\bZero\s*Two\b",
    r"\bIzumi\s*Sagiri\b",
    r"\bShirogane\s*Noel\b",
    r"\bKanade\s*Tachibana\b",
    r"\bDark\s*Magician(?:\s*Girl)?\b",
    r"\bBlue[\s-]*Eyes?\b",
    r"\bMagic:\s*The\s*Gathering\b",
    r"\bMTG\b",
    # Chinese IP & suggestive words
    r"海贼王|航海王|宝可梦|口袋妖怪|游戏王|火影忍者|火影|死神|龙珠|进击的巨人|原神|崩坏星穹铁道|鸣潮|碧蓝航线|蔚蓝档案|魔法少女小圆|鹿目圆|初音未来|麦当劳|女帝|娜美|罗宾|纲手|雏田|蕾姆|狂三|明日香|零二|兔女郎|大灯|女汤|有容|女神炮弹|豹纹|奶香波波|波波糖|芋泥波波",
    # English suggestive words
    r"\bbunny\s*girl\b",
    r"\bbikini\b",
    r"\bhot\s*spring\b",
    r"\bvoluptuous\b",
    r"\bbig\s*lamp\b",
    r"\btemptation\b",
    r"\bhealth\s*room\b",
    r"\bleopard\b",
    r"\bsexy\b",
    r"\bwaifu\s+honey\b",
    r"\bproduction:\s*\w+\b",
    r"\bCMan\b",
    r"\bMYD\b",
    r"\bKFK\b",
    r"\bMANKA\b",
    r"\btrainner\b",
    r"\btrainer\b",
    r"-current\b",
]
STRIP_RE = re.compile("|".join(STRIP_PHRASES), re.I)


def infer_category(name: str, shopee_cat: str) -> str:
    upper = name.upper()
    if any(k in upper for k in ["[ACCESSORIES]", "SLEEVE", "PLAYMAT", "BINDER", "TUBE", "TOPLOADER", "[MANKA]"]):
        return "Accessories & Sleeves"
    if any(k in upper for k in ["[BADGE]", "[TOYS]", "BUILDING BLOCK"]):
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
    if any(k in upper for k in ["UNION ARENA", "LYCEE", "GIRLISH MARINE", "NIKKE", "[DIY CARD]", "DIY"]):
        return "Other Anime TCG"
    if "Playmat" in shopee_cat or "Accessories" in shopee_cat:
        return "Accessories & Sleeves"
    return "Collectibles & Others"


def extract_clean_descriptor(raw_name: str, code: str) -> str:
    s = raw_name
    if code:
        # Remove the code itself so we don't duplicate it inside descriptor
        s = re.sub(re.escape(code), " ", s, flags=re.I)
    s = STRIP_RE.sub(" ", s)
    # Strip loose punctuation, duplicate words, and stray symbols
    s = re.sub(r"\b(TCG|ANIME|CARD|CARDS|SERIES|COLLECTION|TYPE|EDITION|GROUP|SET|DISCONTINUE\d*|V\d+|EX[-]?\d*)\b", lambda m: m.group(0) if m.group(0).lower() in ("gold", "foil", "holo", "magic", "dragon", "star", "dream", "knight", "wedding", "summer", "winter", "new", "year") else " ", s, flags=re.I)
    s = re.sub(r"[\|\-\_\/\\\:\;\,\.\(\)\[\]\{\}\!\?\~\+\&\*]+", " ", s)
    s = re.sub(r"\b\d{4,}\b", " ", s)  # remove stray long numbers like 190626
    s = re.sub(r"\s+", " ", s).strip()
    # Keep up to 42 clean chars of meaningful English/CJK theme flavor if present
    words = []
    seen = set()
    for w in s.split():
        wl = w.lower()
        if len(w) <= 1 and w.isascii():
            continue
        if wl in ("pcs", "pc", "a", "b", "c", "d", "k1", "p2", "mix", "girl", "girls", "the", "of", "and", "in", "for", "with", "by", "to", "at", "on", "no"):
            continue
        if wl not in seen:
            seen.add(wl)
            words.append(w)
    out = " ".join(words)
    if len(out) > 36:
        out = out[:36].rsplit(" ", 1)[0].strip()
    return out


def build_compliant_title(
    raw_name: str,
    category: str,
    code: str,
    pcs: str,
    product_id: str,
) -> str:
    upper = raw_name.upper()
    code_suffix = f" [{code}]" if code else f" [DW-{product_id[-5:]}]"
    pcs_part = f" ({pcs})" if pcs else ""

    # 1. Card Sleeves
    if "SLEEVE" in upper:
        size_m = re.search(r"\d{2}\s*mm\s*x\s*\d{2}\s*mm", raw_name, re.I)
        size_str = size_m.group(0).replace(" ", "") if size_m else "67x92mm"
        holo = "Holo Foil " if "HOLO" in upper else ""
        title = f"[{BRAND_SHORT}] {holo}Anime TCG Card Sleeves {size_str} Protector Pack{pcs_part}{code_suffix}"

    # 2. Playmat Tube
    elif "PLAYMAT" in upper and "TUBE" in upper:
        title = f"[{BRAND_SHORT}] Transparent Hexagon Playmat Storage Tube with Black Caps | TCG Mat Case{code_suffix}"

    # 3. Toploader
    elif "TOPLOADER" in upper:
        pt_m = re.search(r"\b(\d{2,3}\s*pt)\b", raw_name, re.I)
        pt = pt_m.group(1).lower() if pt_m else "35pt"
        title = f"[{BRAND_SHORT}] {pt.upper()} Clear HD Toploader Hard Card Protector Case{pcs_part or ' (100PCS)'}{code_suffix}"

    # 4. Card Binder / Album
    elif "BINDER" in upper or "ALBUM" in upper:
        slot_m = re.search(r"\b(\d{2,4}\s*slot)\b", raw_name, re.I)
        slot = slot_m.group(1).replace(" ", "-").title() if slot_m else "360-Slot"
        title = f"[{BRAND_SHORT}] Premium 3x3 {slot} PU Leather Zipper TCG Card Album Binder (Dustproof){code_suffix}"

    # 5. Other Accessories
    elif category == "Accessories & Sleeves":
        cleaned = raw_name
        if code:
            cleaned = re.sub(re.escape(code), " ", cleaned, flags=re.I)
        cleaned = STRIP_RE.sub(" ", cleaned)
        cleaned = re.sub(r"[\-\|]+$", "", re.sub(r"\s+", " ", cleaned)).strip(" -|")
        if len(cleaned) > 52:
            cleaned = cleaned[:52].rsplit(" ", 1)[0].strip(" -|")
        title = f"[{BRAND_SHORT}] TCG Card Protector & Storage Accessory - {cleaned or 'Hobby Organizer'}{code_suffix}"

    # 6. Pin Badges
    elif "[BADGE]" in upper or "BADGE" in upper:
        sz = extract_badge_size(raw_name) or "75mm"
        ver_m = re.search(r"\b(v\d+)\b", raw_name, re.I)
        ver = f" {ver_m.group(1).upper()}" if ver_m else ""
        title = f"[{BRAND_SHORT}] Anime Collectible Tinplate Pin Badge {sz}{ver} Hobby Edition{code_suffix}"

    # 7. Building Blocks / Toys
    elif "[TOYS]" in upper or "BUILDING BLOCK" in upper:
        title = f"[{BRAND_SHORT}] Golden Football Collectible Building Blocks Display Model Set{pcs_part}{code_suffix}"

    # 8. Boxed / Booster Packs
    elif "BOXED" in upper or "BOOSTER" in upper or "BOX" in upper and "CARD" in upper:
        theme = extract_clean_descriptor(raw_name, code)
        theme_str = f" - {theme}" if theme else " - Collector Edition"
        title = f"[{BRAND_SHORT}] Ready Stock Anime Hobby Card Collector Box{theme_str}{code_suffix}"

    # 9. Collectible Anime Art Cards (Main Catalog)
    else:
        theme_base = SERIES_THEME_DICT.get(category, "Anime Collector Series")
        extra = extract_clean_descriptor(raw_name, code)
        foil = "Foil " if any(k in upper for k in ["GOLD", "FOIL", "HOLO", "SIGNATURE", "FLASH"]) else ""
        if extra and len(extra) >= 4:
            candidate = f"[{BRAND_SHORT}] {foil}Anime Collector Art Card Set{pcs_part} - {extra} | {theme_base}{code_suffix}"
            if len(candidate) <= 120:
                title = candidate
            else:
                title = f"[{BRAND_SHORT}] {foil}Anime Collector Art Card Set{pcs_part} - {extra}{code_suffix}"
        else:
            title = f"[{BRAND_SHORT}] {foil}Anime Collector Art Card Set{pcs_part} - {theme_base}{code_suffix}"

    # Enforce Shopee 20-120 char limit on clean word boundary while ALWAYS preserving code_suffix
    title = re.sub(r"\s+", " ", title).strip()
    if len(title) > 120:
        max_body = 120 - len(code_suffix)
        raw_body = title[: len(title) - len(code_suffix)]
        body = raw_body[:max_body].rsplit(" ", 1)[0].rstrip(" -|,/(")
        title = f"{body}{code_suffix}"
    if len(title) < 25:
        title = f"[{BRAND_SHORT}] Anime Hobby Collector Card Set{code_suffix}"
    return title


def build_compliant_description(
    raw_name: str,
    raw_desc: str,
    category: str,
    code: str,
    pcs: str,
    product_id: str,
) -> str:
    upper = raw_name.upper()
    display_code = code or f"DW-{product_id[-5:]}"
    theme_base = SERIES_THEME_DICT.get(category, "Anime Collector Series")

    # 1. Playmat Tube / Toploader / Binder / Generic Accessories
    if category == "Accessories & Sleeves" and "SLEEVE" not in upper:
        cleaned_lines = []
        for line in raw_desc.splitlines():
            st = line.strip()
            if not st:
                continue
            if re.search(
                r"(https?://|discord|web\s*site|buy with \$0|harga borong|not official|99%\s+as\s+original|uncensored|\bnsfw\b)",
                st,
                re.I,
            ):
                continue
            # Also strip brand names from accessory copy (e.g. "Pokemon / Yu-Gi-Oh / Hololive")
            st = re.sub(
                r"(pok[eé]mon|one[\s\-]*piece|yu[\s\-]*gi[\s\-]*oh!?|hololive|magic:\s*the\s*gathering|\bmtg\b|naruto|bleach|dragon\s*ball|genshin|honkai)",
                "TCG",
                st,
                flags=re.I,
            )
            cleaned_lines.append(st)
        body = "\n".join(cleaned_lines[:22])
        if len(body) >= 80:
            desc = (
                f"【{BRAND_FULL}】\n"
                f"Item Code: {display_code}\n"
                f"Ready Stock in Malaysia · Fast & Secure Packaging\n\n"
                f"{body}\n\n"
                f"Packing & Shipping:\n"
                f"- Ready stock shipped from Malaysia within 1-2 working days.\n"
                f"- Packed with protective padding to help prevent transit damage.\n"
                f"- Chat with us on Shopee if you have any questions before ordering!"
            )
            return desc[:2950]

    # 2. Card Sleeves
    if "SLEEVE" in upper:
        return (
            f"【{BRAND_FULL}】\n"
            f"Product: Holo Anime TCG Card Sleeves Protector Pack\n"
            f"Item Code: {display_code}\n"
            f"Size: 67mm x 92mm (Standard TCG Card Size)\n"
            f"Quantity: Approx. 57-60 sleeves per pack (factory bulk packed)\n\n"
            f"Highlights:\n"
            f"- Smooth holo-effect finish with vibrant anime artwork\n"
            f"- Fits standard trading cards (63.5mm x 88mm)\n"
            f"- Helps protect collectible cards from dust, fingerprints & edge wear\n"
            f"- Ready stock in Malaysia, shipped with protective packaging\n\n"
            f"Note:\n"
            f"- Slight quantity variance (+/- 1-2 pcs) may occur from factory packing.\n"
            f"- Please select your preferred option before checkout. Feel free to message us via Shopee Chat for assistance!"
        )

    # 3. Pin Badges
    if "[BADGE]" in upper or "BADGE" in upper:
        sz = extract_badge_size(raw_name) or "75mm"
        return (
            f"【{BRAND_FULL}】\n"
            f"Product: Anime Collectible Tinplate Pin Badge ({sz})\n"
            f"Item Code: {display_code}\n"
            f"Material: Glossy printed tinplate with safety pin back\n\n"
            f"Highlights:\n"
            f"- Crisp high-definition anime artwork print\n"
            f"- Great for ita-bags, backpacks, display boards & hobby collections\n"
            f"- Ready stock in Malaysia with protective bubble-wrap shipping\n\n"
            f"Notice:\n"
            f"- Minor lighting/screen color differences may occur.\n"
            f"- Please chat with us on Shopee if you need help choosing options!"
        )

    # 4. Building Blocks / Toys
    if "[TOYS]" in upper or "BUILDING BLOCK" in upper:
        return (
            f"【{BRAND_FULL}】\n"
            f"Product: Golden Football Collectible Building Blocks Display Model\n"
            f"Item Code: {display_code}\n"
            f"Assembly: Self-assembly mini brick kit with display packaging\n\n"
            f"Highlights:\n"
            f"- Metallic gold finish ideal for desk display, room decor & collector gifts\n"
            f"- Multiple model options available (select variation before checkout)\n"
            f"- Ready stock in Malaysia, safely packed for delivery\n\n"
            f"Notice:\n"
            f"- Contains small parts; suitable for hobby builders and collectors.\n"
            f"- Message us on Shopee Chat if you have any questions!"
        )

    # 5. Boxed Collector Cards
    if "BOXED" in upper or ("BOX" in upper and "CARD" in upper):
        return (
            f"【{BRAND_FULL}】\n"
            f"Product: Anime Hobby Collector Card Box\n"
            f"Item Code: {display_code}\n"
            f"Series: {theme_base}\n\n"
            f"Highlights:\n"
            f"- Factory-sealed hobby collector box with assorted anime character art cards\n"
            f"- Crisp printing and foil highlights for album & binder display\n"
            f"- Ready stock in Malaysia · Packed with cardboard & bubble wrap\n\n"
            f"Collector Notice:\n"
            f"- These are independent anime hobby collector cards for personal display & collection.\n"
            f"- Cards inside sealed packs are randomly assorted.\n"
            f"- Feel free to reach out via Shopee Chat for any questions before ordering!"
        )

    # 6. Default: Collector Anime Art Cards (Main Catalog)
    qty_line = f"Pack Quantity: {pcs}\n" if pcs else ""
    return (
        f"【{BRAND_FULL}】\n"
        f"Item Code: {display_code}\n"
        f"Series: {theme_base}\n"
        f"{qty_line}"
        f"Card Type: Custom Anime Art Display & Hobby Collector Card\n\n"
        f"Highlights:\n"
        f"- High-definition artwork printing with vibrant collector finish\n"
        f"- Standard TCG display size, fits 67x92mm sleeves, binders & 35pt toploaders\n"
        f"- Ideal for anime art fans, binder collections & desk display\n"
        f"- Ready stock in Malaysia · Shipped with protective sleeve & cardboard backing\n\n"
        f"Important Notice:\n"
        f"- These are independent fan-art collector display cards intended for personal hobby collection and display only (not for official tournament play).\n"
        f"- Actual colors may vary slightly due to screen settings and lighting.\n"
        f"- Have questions about this item ({display_code})? Message us anytime via Shopee Chat!"
    )


def sanitize_option_name(name: str, fallback_idx: int) -> str:
    s = name.strip()
    if not s:
        return f"Option {fallback_idx}"
    s = re.sub(r"\b(nsfw|xxx|r18|uncensored|sexy|nude)\b", "Art", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > 20:
        s = s[:20].rstrip(" -/,")
    return s or f"Option {fallback_idx}"


def sanitize_var_label(label: str) -> str:
    s = (label or "Option").strip()
    if len(s) > 14:
        s = s[:14].strip()
    return s or "Option"


# ---------------------------------------------------------------------------
# Write Shopee Mass Upload Workbook (Exact 46-Column Layout)
# ---------------------------------------------------------------------------
SHOPEE_HEADERS_ROW1 = [
    "ps_category|0|0",
    "ps_product_name|1|0",
    "ps_product_description|1|0",
    "ps_maximum_purchase_quantity|0|0",
    "ps_maximum_purchase_quantity_start_date|0|0",
    "ps_maximum_purchase_quantity_time_period|0|0",
    "ps_maximum_purchase_quantity_end_date|0|0",
    "ps_minimum_purchase_quantity|0|0",
    "ps_sku_parent_short|0|0",
    "ps_dangerous_goods|0|0",
    "et_title_variation_integration_no|0|0",
    "et_title_variation_1|0|0",
    "et_title_option_for_variation_1|0|0",
    "et_title_image_per_variation|0|3",
    "et_title_variation_2|0|0",
    "et_title_option_for_variation_2|0|0",
    "ps_price|1|1",
    "ps_direct_listing_price.PH|1|0",
    "ps_direct_listing_price.SG|1|0",
    "ps_direct_listing_price.TH|1|0",
    "ps_stock|0|1",
    "ps_sku_short|0|0",
    "ps_new_size_chart|0|1",
    "et_title_size_chart|0|3",
    "ps_gtin_code|0|0",
    "ps_item_cover_image|0|3",
    "ps_item_image_1|0|3",
    "ps_item_image_2|0|3",
    "ps_item_image_3|0|3",
    "ps_item_image_4|0|3",
    "ps_item_image_5|0|3",
    "ps_item_image_6|0|3",
    "ps_item_image_7|0|3",
    "ps_item_image_8|0|3",
    "ps_weight|1|1",
    "ps_length|0|1",
    "ps_width|0|1",
    "ps_height|0|1",
    "channel_id.2000|0|0",
    "channel_id.2001|0|0",
    "channel_id.2100|0|0",
    "channel_id.2200|0|0",
    "channel_id.20087|0|0",
    "channel_id.20097|0|0",
    "ps_product_pre_order_dts|0|1",
    "et_title_reason|0|0",
]

SHOPEE_HEADERS_ROW3 = [
    "Category",
    "Product Name",
    "Product Description",
    "Maximum Purchase Quantity",
    "Maximum Purchase Quantity - Start Date",
    "Maximum Purchase Quantity - Time Period (in Days)",
    "Maximum Purchase Quantity - End Date",
    "Minimum Purchase Quantity",
    "Parent SKU",
    "Dangerous Goods",
    "Variation Integration No.",
    "Variation Name1",
    "Option for Variation 1",
    "Image per Variation",
    "Variation Name2",
    "Option for Variation 2",
    "Price",
    "Direct Listing Price:PH",
    "Direct Listing Price:SG",
    "Direct Listing Price:TH",
    "Stock",
    "SKU",
    "Size Chart Template",
    "Size Chart Image",
    "GTIN",
    "Cover image",
    "Item Image 1",
    "Item Image 2",
    "Item Image 3",
    "Item Image 4",
    "Item Image 5",
    "Item Image 6",
    "Item Image 7",
    "Item Image 8",
    "Weight",
    "Length",
    "Width",
    "Height",
    "Doorstep Delivery",
    "Doorstep Delivery (Sea Shipping)",
    "Bulky Delivery",
    "Doorstep Delivery (Brunei)",
    "Self Collection Locker (SPX Express)",
    "Self Collection Point (SPX Express)",
    "Pre-order DTS",
    "Fail Reason",
]


def write_shopee_upload_xlsx(path: Path, items: list[dict[str, Any]]) -> int:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Template"

    # Rows 1-6 match Shopee Mass Upload Template row layout so you can copy Rows 7+
    # directly into the fresh template downloaded from your NEW Shopee Seller Centre account!
    ws.append(SHOPEE_HEADERS_ROW1)
    ws.append(["basic", "PASTE_ROWS_7_ONWARD_INTO_NEW_SHOPEE_ACCOUNT_TEMPLATE", "", ""])
    ws.append(SHOPEE_HEADERS_ROW3)
    ws.append(["Optional", "Mandatory", "Mandatory"] + [""] * 43)
    ws.append(["Important: Copy rows 7 onward from this sheet and paste at Row 7 of your NEW Shopee shop's Mass Upload Basic Template."] + [""] * 45)
    ws.append(["Name: 20-120 chars | Desc: 20-3000 chars | Var1: <=14 | Opt1: <=20"] + [""] * 45)

    header_fill = PatternFill("solid", fgColor="ED7D31")
    note_fill = PatternFill("solid", fgColor="FFF2CC")
    bold_white = Font(bold=True, color="FFFFFF")
    for col_idx in range(1, len(SHOPEE_HEADERS_ROW3) + 1):
        c3 = ws.cell(row=3, column=col_idx)
        c3.fill = header_fill
        c3.font = bold_white
    ws.cell(row=5, column=1).fill = note_fill
    ws.cell(row=5, column=1).font = Font(bold=True, color="7F6000")

    row_count = 0
    seen_skus: set[str] = set()

    for idx, p in enumerate(items, 1):
        variants = p["variants"]
        is_multi = len(variants) > 1 or (len(variants) == 1 and variants[0]["raw_name"] != "")
        integ_no = f"DW-{idx:04d}" if is_multi else ""
        var1_name = sanitize_var_label(p["variation_label"]) if is_multi else ""
        cat_id = p["shopee_category_id"]
        parent_sku = p["parent_sku_out"]

        # Gallery images (up to 8 excluding cover)
        cover = p["cover_image"]
        gallery = [u for u in p["gallery_images"] if u and u != cover][:8]
        gallery += [""] * (8 - len(gallery))

        for v_idx, v in enumerate(variants, 1):
            # Shopee allows Variation 2 if comma-separated
            opt1 = ""
            var2_name = ""
            opt2 = ""
            if is_multi:
                if "," in v["raw_name"]:
                    parts = [x.strip() for x in v["raw_name"].split(",", 1)]
                    opt1 = sanitize_option_name(parts[0], v_idx)
                    var2_name = "Style"
                    opt2 = sanitize_option_name(parts[1], v_idx)
                else:
                    opt1 = sanitize_option_name(v["raw_name"] or f"Option {v_idx}", v_idx)

            # Unique SKU preserving product code
            base_sku = f"{parent_sku}-{v_idx}" if is_multi else parent_sku
            sku = base_sku
            dup_n = 2
            while sku in seen_skus:
                sku = f"{base_sku}-{dup_n}"
                dup_n += 1
            seen_skus.add(sku)

            first_row = v_idx == 1
            row = [
                cat_id if first_row else "",  # A: Category ID
                p["new_name"] if first_row else "",  # B: Product Name
                p["new_desc"] if first_row else "",  # C: Product Description
                "",  # D: MaxPQ
                "",  # E
                "",  # F
                "",  # G
                "",  # H: MinPQ
                parent_sku if first_row else "",  # I: Parent SKU
                "No" if first_row else "",  # J: Dangerous Goods
                integ_no,  # K: Variation Integration No.
                var1_name if is_multi else "",  # L: Variation Name1
                opt1,  # M: Option for Variation 1
                v["option_image"] if is_multi else "",  # N: Image per Variation
                var2_name,  # O: Variation Name2
                opt2,  # P: Option for Variation 2
                round(v["price_myr"], 2),  # Q: Price (MYR)
                v["price_ph"],  # R: Direct Listing Price:PH
                v["price_sg"],  # S: Direct Listing Price:SG
                v["price_th"],  # T: Direct Listing Price:TH
                int(v["stock"]),  # U: Stock
                sku,  # V: SKU
                "",  # W: Size Chart Template
                "",  # X: Size Chart Image
                "",  # Y: GTIN
                cover if first_row else "",  # Z: Cover image
                gallery[0] if first_row else "",  # AA
                gallery[1] if first_row else "",  # AB
                gallery[2] if first_row else "",  # AC
                gallery[3] if first_row else "",  # AD
                gallery[4] if first_row else "",  # AE
                gallery[5] if first_row else "",  # AF
                gallery[6] if first_row else "",  # AG
                gallery[7] if first_row else "",  # AH
                round(max(0.01, v["weight_kg"]), 2),  # AI: Weight
                int(max(1, v["length_cm"])),  # AJ: Length
                int(max(1, v["width_cm"])),  # AK: Width
                int(max(1, v["height_cm"])),  # AL: Height
                "On",  # AM: Doorstep Delivery
                "Off",  # AN
                "Off",  # AO
                "Off",  # AP
                "Off",  # AQ
                "Off",  # AR
                "",  # AS: Pre-order DTS
                "",  # AT: Fail Reason
            ]
            ws.append(row)
            row_count += 1

    ws.freeze_panes = "A7"
    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 55
    ws.column_dimensions["C"].width = 60
    ws.column_dimensions["I"].width = 18
    ws.column_dimensions["Q"].width = 10
    ws.column_dimensions["U"].width = 8
    ws.column_dimensions["V"].width = 20
    wb.save(path)
    return row_count


def write_audit_workbook(path: Path, all_items: list[dict[str, Any]]) -> None:
    wb = openpyxl.Workbook()
    ws_all = wb.active
    ws_all.title = "All_Rewritten_Review"
    ws_excl = wb.create_sheet("Excluded_Keep_On_Own_Site")

    headers = [
        "Old Product ID",
        "Preserved Code",
        "Parent SKU (New)",
        "Status",
        "Total Stock",
        "Variants",
        "Old Product Name",
        "New Product Name (Dino Waifu TCG)",
        "New Name Len",
        "New Description (Dino Waifu TCG)",
        "Warnings / Action Notes",
    ]
    ws_all.append(headers)
    ws_excl.append(headers)

    hdr_fill = PatternFill("solid", fgColor="1E293B")
    hdr_font = Font(bold=True, color="FFFFFF")
    for ws in (ws_all, ws_excl):
        for col in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col)
            cell.fill = hdr_fill
            cell.font = hdr_font
        ws.freeze_panes = "A2"

    for p in all_items:
        row = [
            p["id"],
            p["code"],
            p["parent_sku_out"],
            p["status"],
            p["total_stock"],
            len(p["variants"]),
            p["old_name"],
            p["new_name"],
            len(p["new_name"]),
            p["new_desc"],
            " | ".join(p["warnings"]),
        ]
        ws_all.append(row)
        if p["status"].startswith("EXCLUDED"):
            ws_excl.append(row)

    for ws in (ws_all, ws_excl):
        ws.column_dimensions["A"].width = 14
        ws.column_dimensions["B"].width = 16
        ws.column_dimensions["C"].width = 18
        ws.column_dimensions["D"].width = 18
        ws.column_dimensions["G"].width = 52
        ws.column_dimensions["H"].width = 56
        ws.column_dimensions["J"].width = 62
        ws.column_dimensions["K"].width = 42
        for r in ws.iter_rows(min_row=2):
            for c in (r[6], r[7], r[9]):
                c.alignment = Alignment(wrap_text=True, vertical="top")

    wb.save(path)


def main() -> None:
    basic_rows = read_xlsx_rows(find_latest("mass_update_basic_info_*.xlsx"))
    media_rows = read_xlsx_rows(find_latest("mass_update_media_info_*.xlsx"))
    sales_rows = read_xlsx_rows(find_latest("mass_update_sales_info_*.xlsx"))
    shipping_rows = read_xlsx_rows(find_latest("mass_update_shipping_info_*.xlsx"))

    # 1. Basic info
    products: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for r in basic_rows:
        if int(r.get("_row", "0") or 0) < 7:
            continue
        pid = r.get("A", "").strip()
        if not pid:
            continue
        products[pid] = {
            "id": pid,
            "old_parent_sku": r.get("B", "").strip(),
            "old_name": r.get("C", "").strip(),
            "old_desc": r.get("D", ""),
            "shopee_category_id": "101392",
            "shopee_category_raw": "",
            "cover_image": "",
            "gallery_images": [],
            "variation_label": "",
            "option_images": {},
            "variants": [],
        }
        order.append(pid)

    # 2. Media info
    media_hdr = next((r for r in media_rows if r.get("_row") == "1"), {})
    opt_name_cols: dict[int, str] = {}
    opt_img_cols: dict[int, str] = {}
    for col, key in media_hdr.items():
        if col == "_row":
            continue
        m1 = re.match(r"et_title_option_(\d+)_for_variation_1$", key)
        m2 = re.match(r"et_title_option_image_(\d+)_for_variation_1$", key)
        if m1:
            opt_name_cols[int(m1.group(1))] = col
        elif m2:
            opt_img_cols[int(m2.group(1))] = col

    for r in media_rows:
        if int(r.get("_row", "0") or 0) < 7:
            continue
        pid = r.get("A", "").strip()
        if pid not in products:
            continue
        p = products[pid]
        cat_raw = r.get("D", "").strip()
        p["shopee_category_raw"] = cat_raw
        m_cid = re.match(r"^(\d+)", cat_raw)
        if m_cid:
            p["shopee_category_id"] = m_cid.group(1)

        cover = r.get("E", "").strip()
        gallery = []
        for col in ["E", "F", "G", "H", "I", "J", "K", "L", "M"]:
            u = r.get(col, "").strip()
            if u.startswith("http") and u not in gallery:
                gallery.append(u)
        p["cover_image"] = cover or (gallery[0] if gallery else "")
        p["gallery_images"] = gallery
        p["variation_label"] = r.get("P", "").strip()
        omap: dict[str, str] = {}
        for idx, ncol in opt_name_cols.items():
            oname = r.get(ncol, "").strip()
            icol = opt_img_cols.get(idx)
            oimg = r.get(icol, "").strip() if icol else ""
            if oname and oimg.startswith("http"):
                omap[oname.lower()] = oimg
        p["option_images"] = omap

    # 3. Shipping info
    ship_map: dict[tuple[str, str], dict[str, float]] = {}
    for r in shipping_rows:
        if int(r.get("_row", "0") or 0) < 7:
            continue
        pid = r.get("A", "").strip()
        vid = r.get("D", "").strip()
        if not pid:
            continue
        ship_map[(pid, vid)] = {
            "weight_kg": float(r.get("F") or 0.05),
            "length_cm": float(r.get("G") or 10),
            "width_cm": float(r.get("H") or 10),
            "height_cm": float(r.get("I") or 2),
        }

    # 4. Sales info
    for r in sales_rows:
        if int(r.get("_row", "0") or 0) < 7:
            continue
        pid = r.get("A", "").strip()
        if pid not in products:
            continue
        p = products[pid]
        vid = r.get("C", "").strip()
        vname = r.get("D", "").strip()
        sku = r.get("F", "").strip()
        price_myr = float(r.get("G") or 0)
        price_ph = r.get("H", "").strip()
        price_sg = r.get("I", "").strip()
        price_th = r.get("J", "").strip()
        stock = max(0, int(float(r.get("L") or 0)))

        omap = p["option_images"]
        oimg = omap.get(vname.lower(), "")
        if not oimg and "," in vname:
            oimg = omap.get(vname.split(",")[0].strip().lower(), "")

        sh = ship_map.get((pid, vid), {"weight_kg": 0.05, "length_cm": 10, "width_cm": 10, "height_cm": 2})
        p["variants"].append(
            {
                "id": vid,
                "raw_name": vname,
                "raw_sku": sku,
                "price_myr": price_myr,
                "price_ph": price_ph,
                "price_sg": price_sg,
                "price_th": price_th,
                "stock": stock,
                "option_image": oimg,
                **sh,
            }
        )

    # 5. Rewrite & classify every listing
    all_items: list[dict[str, Any]] = []
    cover_counter = Counter()
    seen_parent_skus: set[str] = set()

    for pid in order:
        p = products[pid]
        if not p["variants"]:
            continue
        p["total_stock"] = sum(v["stock"] for v in p["variants"])
        category = infer_category(p["old_name"], p["shopee_category_raw"])
        code = extract_product_code(
            p["old_name"], p["old_parent_sku"], [v["raw_sku"] for v in p["variants"]]
        )
        pcs = extract_pcs(p["old_name"], p["old_desc"])

        # Build unique Parent SKU preserving original product code
        base_psku = code if code else f"DW-{pid[-6:]}"
        psku = base_psku
        n = 2
        while psku in seen_parent_skus:
            psku = f"{base_psku}-{n}"
            n += 1
        seen_parent_skus.add(psku)

        status, reason = classify_listing(p["old_name"], p["old_desc"], p["total_stock"])
        new_name = build_compliant_title(p["old_name"], category, code, pcs, pid)
        new_desc = build_compliant_description(p["old_name"], p["old_desc"], category, code, pcs, pid)

        warnings: list[str] = []
        if status.startswith("EXCLUDED"):
            warnings.append(reason)
        if not code:
            warnings.append(f"No trailing code in original title; assigned {psku}")

        prices = [v["price_myr"] for v in p["variants"] if v["price_myr"] > 0]
        if prices and max(prices) / min(prices) > 7.0:
            warnings.append(f"PRICE RATIO > 7x ({min(prices):.2f}..{max(prices):.2f}) — Shopee MY rejects >7x; split or adjust")
        elif prices and max(prices) / min(prices) > 5.0:
            warnings.append(f"Price ratio > 5x ({min(prices):.2f}..{max(prices):.2f}) — check Direct Listing SG/PH/TH")

        if any(len(v["raw_name"]) > 20 for v in p["variants"]):
            warnings.append("Long option name auto-trimmed to <=20 chars")

        p["category"] = category
        p["code"] = code
        p["parent_sku_out"] = psku
        p["status"] = status
        p["new_name"] = new_name
        p["new_desc"] = new_desc
        p["warnings"] = warnings
        if not status.startswith("EXCLUDED") and p["cover_image"]:
            cover_counter[p["cover_image"]] += 1
        all_items.append(p)

    # Flag duplicate cover images among safe items
    for p in all_items:
        if not p["status"].startswith("EXCLUDED") and cover_counter[p["cover_image"]] > 1:
            p["warnings"].append("Duplicate cover image across listings — Shopee requires unique cover photo per listing")

    safe_instock = [p for p in all_items if p["status"] == "SAFE_INSTOCK"]
    all_safe = [p for p in all_items if p["status"] in ("SAFE_INSTOCK", "SAFE_OUTOFSTOCK")]
    excluded_nsfw = [p for p in all_items if p["status"] == "EXCLUDED_NSFW"]
    excluded_dummy = [p for p in all_items if p["status"] == "EXCLUDED_DUMMY"]

    rows_instock = write_shopee_upload_xlsx(OUT_SAFE_INSTOCK, safe_instock)
    rows_all_safe = write_shopee_upload_xlsx(OUT_ALL_SAFE, all_safe)
    write_audit_workbook(OUT_AUDIT_REPORT, all_items)

    # Strict automated compliance verification on all safe outputs
    forbidden_re = re.compile(
        r"(discord|https?://|web\s*site|99%\s+as\s+original|not\s+official|\bnsfw\b|\bxxx\b|\buncensored\b|\br18\b|buy\s+with\s+\$0|pok[eé]mon|one\s*piece|yu-?gi-?oh|naruto|bleach|hololive|pocket\s*monster)",
        re.I,
    )
    violations = 0
    bad_len = 0
    code_lost = 0
    dup_code = 0
    ratio_gt7 = 0
    for p in all_safe:
        m_v = forbidden_re.search(p["new_name"] + "\n" + p["new_desc"])
        if m_v:
            violations += 1
            print("VIOLATION:", p["id"], m_v.group(0), p["new_name"])
        if not (20 <= len(p["new_name"]) <= 120) or not (20 <= len(p["new_desc"]) <= 3000):
            bad_len += 1
            print("BAD LEN:", p["id"], len(p["new_name"]), len(p["new_desc"]))
        if p["code"] and p["code"] not in p["new_name"]:
            code_lost += 1
            print("CODE LOST:", p["id"], p["code"], p["new_name"])
        if p["code"] and p["new_name"].upper().count(p["code"].upper()) > 1:
            dup_code += 1
            print("DUP CODE:", p["id"], p["code"], p["new_name"])
        if any("PRICE RATIO > 7x" in w for w in p["warnings"]):
            ratio_gt7 += 1

    print(f"\n=== Dino Waifu TCG Compliance Rewrite Summary ===")
    print(f"Total source products:    {len(all_items)}")
    print(f"  SAFE_INSTOCK:           {len(safe_instock)} products ({rows_instock} SKU rows) -> {OUT_SAFE_INSTOCK.name}")
    print(f"  ALL_SAFE (incl 0 stk):  {len(all_safe)} products ({rows_all_safe} SKU rows) -> {OUT_ALL_SAFE.name}")
    print(f"  EXCLUDED_NSFW:          {len(excluded_nsfw)} products (keep on your own website!)")
    print(f"  EXCLUDED_DUMMY:         {len(excluded_dummy)} products (placeholder/free-gift removed)")
    print(f"Audit report:             {OUT_AUDIT_REPORT.name}")
    print(f"\nPost-rewrite automated checks on {len(all_safe)} safe listings:")
    print(f"  Forbidden/IP words left: {violations}")
    print(f"  Length limit errors:     {bad_len}")
    print(f"  Product codes lost:      {code_lost}")
    print(f"  Duplicate codes in name: {dup_code}")
    print(f"  Price ratio >7x alerts:  {ratio_gt7}")

    print("\nSample before -> after titles:")
    for p in safe_instock[:12]:
        print(f"  OLD: {p['old_name'][:85]}")
        print(f"  NEW: {p['new_name']}")
        print()


if __name__ == "__main__":
    main()
