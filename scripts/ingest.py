"""Discover source links and prepare private, resumable transcription batches.

Requires requests, beautifulsoup4, FFmpeg, and the groq-transcription skill.
Run with --help. The public catalog is edited independently after review.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from difflib import SequenceMatcher
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.parse import unquote, urljoin
from xml.etree import ElementTree

import requests
from bs4 import BeautifulSoup

INDEX = "https://www.launchvideo.com/directory/all"
SHOWN = "https://shownmedia.com/"
SOCIAL = "https://www.sociallcapital.com/work"
TAPE = "https://www.launchtape.com"
POST = re.compile(r"(?<![\w.-])(?:https?://)?(?:www\.)?(?:x|twitter)\.com/(?:i/web|[A-Za-z0-9_]+)/status/(\d+)")
LINKEDIN = re.compile(r"https?://(?:www\.)?linkedin\.com/(?:embed/)?feed/update/urn:li:(ugcPost|share|activity):(\d+)")
HEADERS = {"User-Agent": "Hooklyze/1.0 (private editorial research)"}


def today():
    return datetime.now(timezone.utc).date().isoformat()


def get(url, **kwargs):
    response = requests.get(url, headers=HEADERS, timeout=(10, 60), **kwargs)
    response.raise_for_status()
    return response


def page(url):
    return BeautifulSoup(get(url).content, "html.parser")


def anchors(doc, origin, selector):
    return {urljoin(origin, item["href"]) for item in doc.select(selector)}


def database(folder):
    folder.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(folder / "queue.sqlite3")
    db.row_factory = sqlite3.Row
    db.executescript("""
    CREATE TABLE IF NOT EXISTS sources (
        url TEXT PRIMARY KEY, origin TEXT NOT NULL, state TEXT DEFAULT 'pending',
        note TEXT DEFAULT '', attempts INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY, url TEXT NOT NULL, state TEXT DEFAULT 'pending',
        note TEXT DEFAULT '', attempts INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS evidence (
        post TEXT, source TEXT, opening TEXT DEFAULT '', PRIMARY KEY(post,source));
    """)
    return db


def add_sources(db, urls, origin):
    db.executemany("INSERT OR IGNORE INTO sources(url,origin) VALUES (?,?)",
                   [(url, origin) for url in sorted(urls)])


def add_post(db, link, source, opening=""):
    match = POST.search(link)
    if match:
        key = match.group(1)
        canonical = "https://" + re.sub(r"^https?://", "", match.group())
    else:
        match = LINKEDIN.search(unquote(link))
        if not match:
            return
        kind, number = match.groups()
        key = f"li-{kind}-{number}"
        canonical = f"https://www.linkedin.com/feed/update/urn:li:{kind}:{number}"
    db.execute("INSERT OR IGNORE INTO posts(id,url) VALUES (?,?)", (key, canonical))
    db.execute("INSERT OR REPLACE INTO evidence(post,source,opening) VALUES (?,?,?)",
               (key, source, opening))


def collect_posts(db, doc, url):
    # Read cited launch-post links, excluding platform navigation and footer handles.
    for link in anchors(doc, url, "a[href]"):
        add_post(db, link, url)
    for match in POST.finditer(doc.get_text(" ", strip=True)):
        add_post(db, match.group(), url)


def discover(db):
    doc = page(INDEX)
    urls = anchors(doc, INDEX, 'main li a[href^="/directory/"]')
    if not urls:
        raise RuntimeError("Directory index layout changed. No launch links found.")
    with db:
        add_sources(db, urls, "Atomik Growth")
    sitemap = ElementTree.fromstring(get(TAPE + "/sitemap.xml").content)
    tape_urls = {TAPE + "/v/" + entry.text.split("/v/", 1)[1]
                 for entry in sitemap.findall(".//{*}loc") if entry.text and "/v/" in entry.text}
    tape_urls.update(anchors(page(TAPE + "/discover"), TAPE, 'main a[href^="/v/"]'))
    with db:
        add_sources(db, tape_urls, "LaunchTape")
    for url, label, selector in [
        (SHOWN, "Shown Media", 'a[href^="/case-studies/"]'),
        (SOCIAL, "Social Capital Inc.", 'a[href^="/work/"]'),
    ]:
        doc = page(url)
        with db:
            add_sources(db, anchors(doc, url, selector), label)
            collect_posts(db, doc, url)


def resolve_source(db, row):
    doc = page(row["url"])
    if row["origin"] == "LaunchTape":
        for tag in doc.select('script[type="application/ld+json"]'):
            item = json.loads(tag.get_text())
            if item.get("@type") == "VideoObject":
                link = item.get("embedUrl") or item.get("contentUrl") or ""
                if POST.search(link) or LINKEDIN.search(unquote(link)):
                    add_post(db, link, row["url"])
                    return
        raise ValueError("Check the publisher and media on the LaunchTape page manually.")
    if row["origin"] != "Atomik Growth":
        collect_posts(db, doc, row["url"])
        return
    line = doc.select_one("#launch-transcript-text li span:last-child")
    for tag in doc.select('script[type="application/ld+json"]'):
        graph = json.loads(tag.get_text()).get("@graph", [])
        for obj in graph:
            if obj.get("@type") == "VideoObject" and POST.search(obj.get("url", "")):
                add_post(db, obj["url"], row["url"], line.get_text(" ", strip=True) if line else "")
                return
    raise ValueError("Page has no matching original video-post URL.")


def process_sources(db, limit, delay):
    rows = db.execute("""SELECT * FROM sources WHERE state != 'resolved'
        ORDER BY attempts, CASE WHEN origin='Atomik Growth' THEN 1 ELSE 0 END, url LIMIT ?""", (limit,)).fetchall()
    for row in rows:
        try:
            with db:
                resolve_source(db, row)
                db.execute("UPDATE sources SET state='resolved',note='' WHERE url=?", (row["url"],))
        except (ValueError, RuntimeError, requests.RequestException) as error:
            with db:
                db.execute("UPDATE sources SET state='retry',attempts=attempts+1,note=? WHERE url=?",
                           (str(error)[:200], row["url"]))
            if isinstance(error, requests.HTTPError) and error.response.status_code == 429:
                break
        time.sleep(delay)


def normalized(text):
    return re.findall(r"[\w]+", text.casefold())


def input_media(row):
    if row["id"].startswith("li-"):
        embed = row["url"].replace("/feed/", "/embed/feed/") + "?collapsed=1"
        video = page(embed).select_one("video[data-sources]")
        if not video:
            raise ValueError("The publisher embed has no available video.")
        variants = [v for v in json.loads(video["data-sources"]) if v.get("type") == "video/mp4"]
        if not variants:
            raise ValueError("No MP4 in publisher embed.")
        smallest = min(variants, key=lambda v: v.get("data-bitrate") or float("inf"))
        return smallest["src"], None, video.get("data-poster-url"), None
    tweet = get("https://api.fxtwitter.com/status/" + row["id"]).json()["tweet"]
    videos = (tweet.get("media") or {}).get("videos") or []
    if len(videos) != 1:
        raise ValueError("Expected one film. Check media and opening manually.")
    film = videos[0]
    duration = float(film["duration"])
    if duration <= 0:
        raise ValueError("Missing source duration.")
    variants = [v for v in film.get("formats", []) if v.get("container") == "mp4"]
    if not variants:
        raise ValueError("No MP4 source rendition.")
    # All renditions include the source audio. Use the smallest for transcription.
    stream = min(variants, key=lambda v: v.get("bitrate") or float("inf"))["url"]
    return stream, duration, film.get("thumbnail_url"), tweet.get("views")


def transcribe_post(db, row, folder, skill, budget):
    stream, duration, poster, views = input_media(row)
    if duration is not None and duration > budget:
        return None
    destination = folder / "review" / row["id"]
    destination.mkdir(parents=True, exist_ok=True)
    transcript = destination / "transcript.json"
    if not transcript.exists():
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            media = Path(temp) / "source.mp4"
            with get(stream, stream=True) as response, media.open("wb") as output:
                for chunk in response.iter_content(512 * 1024):
                    output.write(chunk)
            probe = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                "format=duration:stream=codec_name", "-of", "json", str(media)]))
            if not probe.get("streams"):
                raise ValueError("The film has no audio track.")
            duration = float(probe["format"]["duration"])
            if duration > budget:
                return None
            command = [sys.executable, str(skill), str(media), "--output-dir", str(destination),
                       "--language", "en", "--model", "whisper-large-v3"]
            result = subprocess.run(command, capture_output=True, text=True)
            if result.returncode:
                # Some API failures can echo user credentials. Do not persist their payload.
                if re.search(r"\b429\b", result.stderr or ""):
                    raise RateLimited()
                raise RuntimeError("Groq transcription failed. Check skill configuration or quota.")
    payload = json.loads(transcript.read_text(encoding="utf-8"))
    duration = float(payload["duration_seconds"])
    segments = payload["segments"]
    preview = [{"start": s["start"], "end": s["end"], "text": s["text"].strip()}
               for s in segments if s["start"] < 30]
    heard = " ".join(s["text"] for s in preview)
    evidence = [dict(r) for r in db.execute("SELECT source, opening FROM evidence WHERE post=?",
                                           (row["id"],))]
    comparisons = []
    for e in evidence:
        words = normalized(e["opening"])
        if words:
            comparison = SequenceMatcher(None, words, normalized(heard)[:len(words)]).ratio()
            comparisons.append({"source": e["source"], "openingSimilarity": round(comparison, 3)})
    review = {"post": row["url"], "sources": evidence, "firstTranscriptSegments": heard,
              "candidateSegments": preview, "comparisons": comparisons, "duration": duration,
              "views": views, "snapshot": today() if views is not None else None, "poster": poster,
              "status": "Choose the complete opening from the full transcript. Check timing, source rights and six editorial scores."}
    (destination / "review.json").write_text(json.dumps(review, indent=2, ensure_ascii=False), encoding="utf-8")
    return duration


class RateLimited(RuntimeError):
    pass


def process_films(db, args):
    if not args.skill.is_file() or not os.getenv("GROQ_API_KEY"):
        raise SystemExit("Set GROQ_API_KEY and provide the groq-transcription script path with --skill.")
    remaining = args.audio_seconds
    rows = db.execute("""SELECT * FROM posts WHERE state!='review'
        ORDER BY attempts,id LIMIT ?""", (args.limit,)).fetchall()
    for row in rows:
        try:
            used = transcribe_post(db, row, args.workspace, args.skill, remaining)
            if used is None:
                continue
            remaining -= used
            with db:
                db.execute("UPDATE posts SET state='review',note='' WHERE id=?", (row["id"],))
        except RateLimited:
            print("Transcription rate limit reached. The current item stays queued.")
            break
        except (ValueError, RuntimeError, KeyError, TypeError, requests.RequestException, subprocess.SubprocessError) as error:
            with db:
                db.execute("UPDATE posts SET state='retry',attempts=attempts+1,note=? WHERE id=?",
                           (str(error)[:200], row["id"]))
            if isinstance(error, requests.HTTPError) and error.response.status_code == 429:
                break
        time.sleep(args.delay)


def report(db):
    return {"observed": today(),
            "sourcePages": {r[0]: r[1] for r in db.execute("SELECT origin,COUNT(*) FROM sources GROUP BY origin")},
            "sourceStates": {r[0]: r[1] for r in db.execute("SELECT state,COUNT(*) FROM sources GROUP BY state")},
            "postStates": {r[0]: r[1] for r in db.execute("SELECT state,COUNT(*) FROM posts GROUP BY state")}}


def export_index(db, destination):
    inventory = report(db)
    inventory["sources"] = [dict(row) for row in db.execute(
        "SELECT origin,url FROM sources ORDER BY origin,url")]
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(inventory, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["discover", "resolve", "transcribe", "status"])
    p.add_argument("--workspace", type=Path, default=Path("work/intake"))
    p.add_argument("--limit", type=int, default=10, help="Maximum items to attempt this run")
    p.add_argument("--delay", type=float, default=1.5, help="Seconds between source requests or films")
    p.add_argument("--audio-seconds", type=float, default=900, help="Full-film budget per run")
    p.add_argument("--export-index", type=Path, help="Save a source-page inventory and queue counts.")
    p.add_argument("--skill", type=Path, default=Path.home()/".codex/skills/groq-transcription/scripts/transcribe_groq.py")
    args = p.parse_args()
    if args.limit < 1 or args.delay < 0 or args.audio_seconds <= 0:
        p.error("Provide a positive limit and audio budget, and a nonnegative delay.")
    db = database(args.workspace)
    try:
        if args.step == "discover":
            discover(db)
        if args.step == "resolve":
            process_sources(db, args.limit, args.delay)
        if args.step == "transcribe":
            process_films(db, args)
        if args.export_index:
            export_index(db, args.export_index)
        print(json.dumps(report(db), indent=2))
    finally:
        db.close()


if __name__ == "__main__":
    main()
