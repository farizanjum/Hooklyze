"""Discover additional publisher-native launch films through LaunchTape's public index."""

import argparse
import html
import json
import re
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlsplit

import requests
from bs4 import BeautifulSoup
from import_directory import (
    APP,
    BASE,
    Unusable,
    initialize,
    load,
    opening,
    req,
    save,
    today,
)


def mp4_duration(url):
    for byte_range in ["bytes=0-262143", "bytes=-262144"]:
        with req(url, headers={"Range": byte_range}, stream=True) as response:
            buf = next(response.iter_content(262144), b"")
        if byte_range.startswith("bytes=0") and b"ftyp" not in buf[:64]:
            raise Unusable("No MP4 signature.")
        at = buf.find(b"mvhd")
        if at < 0 or len(buf) < at + 44:
            continue
        version = buf[at + 4]
        if version == 0:
            scale, duration = struct.unpack(">II", buf[at + 16 : at + 24])
        elif version == 1:
            scale, duration = struct.unpack(">IQ", buf[at + 24 : at + 36])
        else:
            continue
        if scale and 0 < duration / scale < 21600:
            return round(duration / scale, 3)
    raise Unusable("No verified source duration.")


def parse_time(value):
    parts = list(map(float, value.replace(",", ".").split(":")))
    return sum(x * (60**i) for i, x in enumerate(parts[::-1]))


def captions(raw):
    groups = re.split(r"\n\s*\n", raw.replace("\r\n", "\n").strip())
    lines = []
    for group in groups:
        m = re.search(
            r"(\d[\d:.,]+)\s*-->\s*(\d[\d:.,]+)[^\n]*\n(.+)", group, re.DOTALL
        )
        if not m:
            continue
        words = html.unescape(re.sub(r"<[^>]*>", "", m[3])).strip()
        words = " ".join(words.split())
        if words:
            lines.append(
                {"start": parse_time(m[1]), "end": parse_time(m[2]), "text": words}
            )
    return lines


def fetch_tape(item):
    url = item["url"]
    slug = "launchtape-" + url.split("/")[-1]
    out = BASE / "rows" / (slug + ".json")
    if out.exists():
        return load(out)
    try:
        with req(url) as response:
            soup = BeautifulSoup(response.content, "html.parser")
        docs = [
            json.loads(s.get_text())
            for s in soup.select('script[type="application/ld+json"]')
        ]
        vid = next((s for s in docs if s.get("@type") == "VideoObject"), None)
        if not vid:
            raise Unusable("No published video metadata.")
        embed = vid.get("embedUrl", "")
        if urlsplit(embed).hostname not in ("www.linkedin.com", "linkedin.com"):
            raise Unusable("No supported native LinkedIn embed.")
        m = re.search(r"urn:li:(ugcPost|activity|share):(\d+)", unquote(embed))
        if not m:
            raise Unusable("No unique publisher post.")
        with req(embed) as response:
            publisher = BeautifulSoup(response.content, "html.parser")
        tag = publisher.select_one("video[data-sources]")
        if not tag:
            raise Unusable("No native source media.")
        asset = tag.get("data-digitalmedia-asset-urn")
        poster = tag.get("data-poster-url")
        if not asset or not poster:
            raise Unusable("Missing publisher media identity or poster.")
        media = "linkedin:" + asset.split(":")[-1]
        variants = [
            v
            for v in json.loads(tag["data-sources"])
            if v.get("type") == "video/mp4"
            and urlsplit(v["src"]).hostname in ("dms.licdn.com", "media.licdn.com")
        ]
        if not variants:
            raise Unusable("No publisher MP4.")
        chosen = min(
            variants, key=lambda v: 0 if "640p" in v["src"] or "720p" in v["src"] else 1
        )
        video = chosen["src"]
        duration = mp4_duration(video)
        sub_url = tag.get("data-captions-url")
        subs = []
        if sub_url and urlsplit(sub_url).hostname in (
            "dms.licdn.com",
            "media.licdn.com",
        ):
            with req(sub_url) as response:
                subs = captions(response.content.decode("utf-8-sig"))
        save(
            BASE / "directory" / (slug + ".json"),
            {
                "transcript_segments": subs,
                "directory": url,
                "nativeCaptions": sub_url,
                "sourceAsset": asset,
                "duration": duration,
            },
        )
        status, segments = opening({"transcript_segments": subs}, duration)
        company = (vid.get("publisher") or {}).get("name") or (
            vid.get("name") or ""
        ).split(" — ")[0]
        crumb = next((x for x in docs if x.get("@type") == "BreadcrumbList"), {})
        crumbs = crumb.get("itemListElement") or []
        source = embed.replace("/embed/feed/", "/feed/").split("?")[0]
        row = {
            "id": "catalog-" + slug,
            "company": company,
            "launch": vid.get("name") or company,
            "line": " ".join(x["text"] for x in segments) if segments else None,
            "openingSegments": segments,
            "hookEnd": segments[-1]["end"] if segments else None,
            "time": segments[0]["start"] if segments else None,
            "openingStatus": status,
            "date": vid.get("uploadDate"),
            "duration": duration,
            "sourceMediaId": media,
            "sourcePostId": "li-" + m[1] + "-" + m[2],
            "stage": "indexed",
            "platform": "LinkedIn",
            "verifiedAt": today(),
            "language": tag.get("data-language"),
            "source": source,
            "video": video,
            "poster": poster,
            "posterSource": poster,
            "directory": url,
            "discoveryUrls": [url],
            "productUrl": None,
            "views": None,
            "snapshot": None,
            "statsSource": None,
            "statsUrl": None,
            "transcriptSource": "Published captions on the original LinkedIn video."
            if segments
            else "No confirmed spoken opening available in the publisher captions.",
            "transcriptUrl": sub_url if segments else None,
            "pattern": None,
            "sector": crumbs[-2]["name"] if len(crumbs) > 2 else None,
            "scores": None,
            "reasons": [],
            "terms": [],
            "gradingMethod": "unscored",
            "take": None,
            "read": None,
            "fix": None,
            "visual": None,
            "embedUrl": embed,
            "rights": "Publisher-hosted video and poster. Public reuse permission unconfirmed.",
            "credit": None,
        }
        save(out, row)
        return row
    except (
        Unusable,
        requests.RequestException,
        ValueError,
        KeyError,
        TypeError,
        RuntimeError,
    ) as ex:
        save(
            BASE / "issues" / (slug + ".json"),
            {
                "slug": slug,
                "error": str(ex)[:200],
                "permanent": isinstance(ex, Unusable),
            },
        )
        return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", default=BASE, type=Path)
    args = parser.parse_args()
    BASE = args.workspace.resolve()
    initialize(BASE)
    index = load(APP / "data/source-index.json")
    known = {r["directory"] for r in load(APP / "data/hooks.json")}
    selected = [
        s
        for s in index["sources"]
        if s["origin"] == "LaunchTape" and s["url"] not in known
    ]
    with ThreadPoolExecutor(4) as pool:
        results = [r for r in pool.map(fetch_tape, selected) if r]
    print(
        "LaunchTape additional media:",
        len(results),
        "; usable publisher caption openings:",
        sum(bool(r["line"]) for r in results),
    )
