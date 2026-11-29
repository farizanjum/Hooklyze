"""Resume source-backed launch film acquisition into private per-record checkpoints."""

import argparse
import hashlib
import html
import json
import os
import re
import tempfile
import threading
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

import requests

APP = Path(__file__).resolve().parents[1]
BASE = Path(
    os.getenv("HOOKLYZE_INTAKE_WORK", str(APP / "work/intake/catalog"))
).resolve()


def initialize(folder):
    global BASE
    BASE = Path(folder).resolve()
    for sub in ["directory", "media", "rows", "issues", "verified"]:
        (BASE / sub).mkdir(parents=True, exist_ok=True)


def today():
    return datetime.now(timezone.utc).date().isoformat()


RSC = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)')
TID = re.compile(r"/status/(\d+)")
MEDIA = re.compile(r"/(?:amplify_video|ext_tw_video|tweet_video)/(\d+)(?:/|\.)")
SESS = threading.local()
LOCK = threading.Lock()
NEXT = {}


class Unusable(Exception):
    pass


def load(p):
    return json.loads(p.read_text(encoding="utf8"))


def save(p, v):
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf8", dir=p.parent, delete=False, suffix=".part"
    ) as tmp:
        json.dump(v, tmp, ensure_ascii=False, separators=(",", ":"))
    Path(tmp.name).replace(p)


def req(url, **kwargs):
    if not hasattr(SESS, "http"):
        SESS.http = requests.Session()
        SESS.http.headers.update(
            {"User-Agent": "Hooklyze/1.0 (public launch directory research)"}
        )
    host = urlsplit(url).hostname
    for attempt in range(3):
        with LOCK:
            start = max(time.monotonic(), NEXT.get(host, 0))
            NEXT[host] = start + 0.32
        time.sleep(max(0, start - time.monotonic()))
        try:
            res = SESS.http.get(url, timeout=(8, 22), **kwargs)
        except (requests.Timeout, requests.ConnectionError):
            if attempt == 2:
                raise
            time.sleep(1 + attempt)
            continue
        if res.status_code == 429:
            try:
                delay = min(120, max(5, int(res.headers.get("Retry-After", "15"))))
            except ValueError:
                delay = 15
            res.close()
            with LOCK:
                NEXT[host] = max(NEXT[host], time.monotonic() + delay)
            continue
        if res.status_code >= 500 and attempt < 2:
            res.close()
            time.sleep(1 + attempt)
            continue
        res.raise_for_status()
        return res
    raise RuntimeError("Publisher rate limit. Retry at a later time.")


def directory(url, slug):
    path = BASE / "directory" / (slug + ".json")
    if path.exists():
        return load(path)
    with req(url) as response:
        source = response.content.decode("utf8")
    item = None
    for m in RSC.finditer(source):
        if "company_name" not in m[1] or "launch_url" not in m[1]:
            continue
        chunk = json.loads(m[1])
        mark = '"launch":{'
        idx = chunk.find(mark)
        if idx >= 0:
            item, _ = json.JSONDecoder().raw_decode(chunk[idx + len(mark) - 1 :])
            break
    if not item:
        raise Unusable("no published launch metadata")
    keys = [
        "company_name",
        "product_name",
        "launched_at",
        "launch_url",
        "company_website",
        "product_url",
        "transcript_segments",
        "transcript_status",
        "transcribed_at",
        "thumbnail_url",
        "views",
        "slug",
    ]
    item = {k: item.get(k) for k in keys}
    sector = re.search(r'"title":"Industry: ([^"]{1,75})"', chunk)
    item["sector"] = sector[1] if sector else None
    item["directory"] = url
    save(path, item)
    return item


def source_media(post_id):
    path = BASE / "media" / (post_id + ".json")
    if path.exists():
        return load(path)
    with req("https://api.fxtwitter.com/status/" + post_id) as response:
        doc = response.json()
    tweet = doc.get("tweet") or {}
    videos = [
        x
        for x in (tweet.get("media") or {}).get("videos", [])
        if x.get("type") == "video"
    ]
    if len(videos) != 1:
        raise Unusable("source post has no unique native video")
    video = videos[0]
    variants = [
        x
        for x in video.get("formats", [])
        if x.get("container") == "mp4"
        and x.get("codec", "h264") == "h264"
        and x.get("url", "").startswith("https://video.twimg.com/")
    ]

    def resolution(variant):
        m = re.search(r"/(\d+)x(\d+)/", variant["url"])
        return min(map(int, m.groups())) if m else 0

    if not variants:
        raise Unusable("no original H264 source")
    variant = min(variants, key=lambda v: abs(resolution(v) - 720))
    media = video.get("id") or (
        MEDIA.search(variant["url"])[1] if MEDIA.search(variant["url"]) else ""
    )
    if not media or not video.get("thumbnail_url") or not video.get("duration"):
        raise Unusable("source missing media identity, duration or poster")
    out = {
        "media": str(media),
        "video": variant["url"],
        "poster": video["thumbnail_url"],
        "duration": video["duration"],
        "views": tweet.get("views"),
        "snapshot": today(),
        "source": tweet.get("url"),
    }
    save(path, out)
    return out


def verify_media(record):
    path = BASE / "verified" / (record["media"] + ".json")
    if path.exists():
        return load(path)["date"]
    with req(record["video"], headers={"Range": "bytes=0-63"}, stream=True) as response:
        header = next(response.iter_content(64), b"")
        if b"ftyp" not in header[:64]:
            raise Unusable("source did not return an MP4 header")
    checked = today()
    save(path, {"date": checked, "url": record["video"]})
    return checked


def opening(item, duration):
    source = item["transcript_segments"]
    if not isinstance(source, list) or not source:
        return "no-transcript", []
    candidates = []
    best = []
    words = 0
    for segment in source[:12]:
        if not isinstance(segment, dict):
            break
        try:
            start = float(segment["start"])
            end = min(float(segment["end"]), duration)
        except (KeyError, ValueError, TypeError):
            break
        line = html.unescape(str(segment.get("text") or "")).strip()
        if not candidates and start > 15:
            return "visual-first", []
        if not line or not re.search(r"[^\W\d_]", line) or end <= start:
            break
        if re.match(
            r"(?i)^\s*[\[(]?(?:music|instrumental|applause|silence|sound effects?|outro music|intro music)[\])]?[.!\s]*$",
            line,
        ):
            return "no-transcript", []
        if re.fullmatch(
            r"(?i)(thanks? for watching|thank you for watching)[!.\s]*", line
        ):
            return "no-transcript", []
        if candidates and (start - candidates[-1]["end"] > 4.5 or end > 35):
            break
        candidates.append(
            {"start": max(0, round(start, 2)), "end": round(end, 2), "text": line}
        )
        words += len(line.split())
        if words > 85:
            break
        if re.search(r'[.!?。！？]["”’\')\]]?$', line):
            best = candidates.copy()
            if words >= 12 or end >= 14:
                break
        if end >= 30:
            break
    if best and all(x["end"] > x["start"] for x in best):
        return "source-transcript", best
    return "no-transcript", []


def fetch(row):
    url = row["url"]
    slug = url.rstrip("/").split("/")[-1]
    path = BASE / "rows" / (slug + ".json")
    if path.exists():
        return load(path)
    try:
        item = directory(url, slug)
        match = TID.search(str(item["launch_url"]))
        if not match:
            raise Unusable("no original X post")
        tid = match[1]
        media = source_media(tid)
        date = verify_media(media)
        duration = float(media["duration"])
        if duration <= 0:
            raise Unusable("invalid film duration")
        status, segments = opening(item, duration)
        line = " ".join(s["text"] for s in segments) if segments else None
        source = (media["source"] or item["launch_url"]).split("?")[0]
        result = {
            "id": "catalog-" + slug,
            "company": item["company_name"],
            "launch": item["product_name"] or item["company_name"],
            "line": line,
            "openingSegments": segments,
            "hookEnd": segments[-1]["end"] if segments else None,
            "openingStatus": status,
            "time": segments[0]["start"] if segments else None,
            "date": item["launched_at"],
            "duration": duration,
            "stage": "indexed",
            "sourcePostId": tid,
            "sourceMediaId": "x:" + media["media"],
            "platform": "X",
            "verifiedAt": date,
            "language": None,
            "source": source,
            "video": media["video"],
            "poster": media["poster"],
            "posterSource": media["poster"],
            "directory": url,
            "discoveryUrls": [url],
            "productUrl": item["company_website"] or item["product_url"],
            "views": media["views"],
            "snapshot": media["snapshot"] if media["views"] is not None else None,
            "statsSource": "X post snapshot via FxTwitter"
            if media["views"] is not None
            else None,
            "statsUrl": "https://api.fxtwitter.com/status/" + tid
            if media["views"] is not None
            else None,
            "transcriptSource": (
                "Published timestamped transcript on LaunchVideo.com. Opening selected at source segment boundaries."
                if segments
                else "No confirmed spoken opening available in the source transcript."
            ),
            "transcriptUrl": url if segments else None,
            "pattern": None,
            "sector": item["sector"],
            "scores": None,
            "reasons": [],
            "terms": [],
            "gradingMethod": "unscored",
            "take": None,
            "read": None,
            "fix": None,
            "visual": None,
            "embedUrl": None,
            "rights": "Publisher-hosted video and poster. Public reuse permission unconfirmed.",
            "credit": None,
        }
        save(path, result)
        return result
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
                "error": str(ex)[:260],
                "permanent": isinstance(ex, Unusable)
                or (
                    isinstance(ex, requests.HTTPError)
                    and ex.response.status_code in [403, 404, 410]
                ),
            },
        )
        return None


def main():
    args = argparse.ArgumentParser()
    args.add_argument(
        "--target",
        type=int,
        default=1000,
        help="Target distinct films with a usable opening",
    )
    args.add_argument("--workers", type=int, default=10)
    args.add_argument(
        "--workspace", type=Path, default=BASE, help="Private checkpoint directory"
    )
    opt = args.parse_args()
    if opt.workers < 1 or opt.workers > 12 or opt.target < 1:
        args.error("Set 1–12 workers and a positive target.")
    initialize(opt.workspace)
    seed = load(APP / "data/hooks.json")
    seed_posts = {m[1] for r in seed if (m := TID.search(r["source"]))}
    seen = {"x:" + m[1] for r in seed if (m := MEDIA.search(r["video"]))}
    indexed = {}

    def add(r):
        if r and r["sourcePostId"] not in seed_posts and r["sourceMediaId"] not in seen:
            indexed[r["id"]] = r
            seen.add(r["sourceMediaId"])
            seed_posts.add(r["sourcePostId"])

    for p in sorted((BASE / "rows").glob("*.json")):
        row = load(p)
        if row["platform"] == "X":
            add(row)
    urls = [
        s
        for s in load(APP / "data/source-index.json")["sources"]
        if s["origin"] == "Atomik Growth"
    ]
    urls.sort(key=lambda r: hashlib.sha1(r["url"].encode()).hexdigest())
    skip = {
        p.stem for p in (BASE / "issues").glob("*.json") if load(p).get("permanent")
    }
    skip.update(p.stem for p in (BASE / "rows").glob("*.json"))
    skip.update(r["directory"].rstrip("/").split("/")[-1] for r in seed)
    urls = iter([r for r in urls if r["url"].split("/")[-1] not in skip])

    def monitor():
        stats = {
            "unique": len(indexed),
            "openings": sum(r["line"] is not None for r in indexed.values()),
            "attempted": len(list((BASE / "rows").glob("*.json")))
            + len(list((BASE / "issues").glob("*.json"))),
            "elapsed": round(time.monotonic() - begin),
        }
        save(BASE / "progress.json", stats)
        print(stats, flush=True)
        return stats

    begin = time.monotonic()
    last = begin
    active = set()
    done = sum(row["line"] is not None for row in indexed.values()) >= opt.target
    with ThreadPoolExecutor(opt.workers) as pool:
        while True:
            while len(active) < opt.workers and not done:
                row = next(urls, None)
                if row is None:
                    done = True
                    break
                active.add(pool.submit(fetch, row))
            if not active:
                break
            ready, active = wait(active, return_when=FIRST_COMPLETED)
            for task in ready:
                add(task.result())
            if time.monotonic() - last > 12:
                stats = monitor()
                last = time.monotonic()
                if stats["openings"] >= opt.target:
                    done = True
    monitor()
    save(BASE / "media-index.json", list(indexed.values()))


if __name__ == "__main__":
    main()
