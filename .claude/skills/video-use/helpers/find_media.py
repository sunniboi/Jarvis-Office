"""Find free b-roll and sound effects, with licence and author (Jarvis-Office addition).

No API key needed. B-roll comes from Wikimedia Commons, sound effects from
Openverse (CC0 and CC BY only). Only the search words are sent.

Usage:
    python helpers/find_media.py broll "washing machine"
    python helpers/find_media.py sfx "water drip" --limit 5
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys

import requests

HEADERS = {"User-Agent": "video-use-find-media/1.0"}


def _plain(value: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", value or "")).split())


def find_broll(query: str, limit: int) -> list[dict]:
    r = requests.get(
        "https://commons.wikimedia.org/w/api.php",
        headers=HEADERS, timeout=30,
        params={
            "action": "query", "format": "json", "generator": "search",
            "gsrsearch": f"filetype:video {query}", "gsrnamespace": 6, "gsrlimit": limit,
            "prop": "videoinfo", "viprop": "url|size|extmetadata",
        },
    )
    r.raise_for_status()
    out = []
    pages = r.json().get("query", {}).get("pages", {}).values()
    for page in sorted(pages, key=lambda p: p.get("index", 0)):
        info = page["videoinfo"][0]
        meta = {k: _plain(str(v.get("value", ""))) for k, v in info.get("extmetadata", {}).items()}
        out.append({
            "title": page["title"].removeprefix("File:"),
            "duration_s": round(info.get("duration") or 0, 1),
            "size": f"{info.get('width')}x{info.get('height')}",
            "license": meta.get("LicenseShortName", "unknown"),
            "author": meta.get("Artist", "unknown"),
            "page": info["descriptionurl"], "download": info["url"],
        })
    return out


def find_sfx(query: str, limit: int) -> list[dict]:
    r = requests.get(
        "https://api.openverse.org/v1/audio/",
        headers=HEADERS, timeout=30,
        params={"q": query, "page_size": limit, "license": "cc0,by", "categories": "sound_effect"},
    )
    r.raise_for_status()
    return [{
        "title": a["title"], "duration_s": round((a.get("duration") or 0) / 1000, 1),
        "license": f"{a['license']} {a.get('license_version') or ''}".strip(),
        "author": a.get("creator") or "unknown",
        "page": a["foreign_landing_url"], "download": a["url"],
    } for a in r.json()["results"]]


def main() -> None:
    ap = argparse.ArgumentParser(description="Find free b-roll and sound effects")
    ap.add_argument("kind", choices=("broll", "sfx"))
    ap.add_argument("query", help="Search words, English finds the most")
    ap.add_argument("--limit", type=int, default=8)
    args = ap.parse_args()
    try:
        results = (find_broll if args.kind == "broll" else find_sfx)(args.query, args.limit)
    except requests.RequestException as e:
        sys.exit(f"search failed: {e}")
    print(json.dumps(results, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
