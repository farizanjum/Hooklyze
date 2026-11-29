"""Publish only distinct, playable, scored openings from private acquisition checkpoints."""

import argparse
import json
import re
import sqlite3
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def source_key(row):
    link = row.get("source") or ""
    post = re.search(r"/status/(\d+)", link)
    if post:
        return "x:" + post.group(1)
    return link.split("?")[0].rstrip("/").casefold()


def media_key(row):
    if row.get("sourceMediaId"):
        return row["sourceMediaId"]
    match = re.search(r"/(?:amplify_video|ext_tw_video)/(\d+)/", row["video"])
    if match:
        return "x:" + match.group(1)
    match = re.search(r"/vid/v2/([^/]+)/", row["video"])
    return "linkedin:" + match.group(1) if match else row["video"].split("?")[0]


def agency_evidence(path):
    out = defaultdict(set)
    if path and path.is_file():
        with sqlite3.connect(path) as database:
            for post, link in database.execute("SELECT post,source FROM evidence"):
                if urlsplit(link).hostname in {
                    "shownmedia.com",
                    "www.shownmedia.com",
                    "www.sociallcapital.com",
                    "sociallcapital.com",
                }:
                    out[post].add(link)
    return out


def sibling_cut(row):
    words = re.findall(r"\w+", (row.get("line") or "").casefold())
    company = re.sub(r"\W+", "", row["company"].casefold())
    # Reuploads can have fresh platform IDs. A long identical opening and the
    # same company + full runtime are additional evidence of the same cut.
    return (
        (company, round(row["duration"]), tuple(words[:24]))
        if len(words) >= 12
        else None
    )


def main():
    app = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, default=app / "work/intake/catalog")
    parser.add_argument("--seed", type=Path, default=app / "data/hooks.json")
    parser.add_argument("--output", type=Path, default=app / "data/catalog.json")
    parser.add_argument(
        "--source-database",
        type=Path,
        help="Optional intake DB with agency source sightings",
    )
    parser.add_argument(
        "--minimum",
        type=int,
        default=1000,
        help="Minimum new scored records before replacing the output",
    )
    args = parser.parse_args()
    from audit_openings import audit
    from enrich_hooks import enrich_entry

    seed = read(args.seed)
    published_exclusions = app / "scripts/source-review-exclusions.json"
    exclusions = read(published_exclusions) if published_exclusions.is_file() else {}
    exclusions_file = args.workspace / "exclusions.json"
    if exclusions_file.is_file():
        exclusions.update(read(exclusions_file))
    posts = {source_key(row) for row in seed}
    media = {media_key(row) for row in seed}
    cuts = {key for row in seed if (key := sibling_cut(row))}
    agencies = agency_evidence(args.source_database)
    dropped = Counter()
    published = []
    candidates = []
    for path in sorted((args.workspace / "rows").glob("*.json")):
        row = read(path)
        recovery_path = args.workspace / "recovery" / path.name
        if recovery_path.exists():
            correction = read(recovery_path)
            for key in [
                "line",
                "openingStatus",
                "openingSegments",
                "time",
                "hookEnd",
                "language",
                "transcriptSource",
                "transcriptUrl",
            ]:
                if key in correction:
                    row[key] = correction[key]
        candidates.append(row)
    anomalies = audit(candidates)
    exclusions.update(anomalies["exclusions"])
    for row in candidates:
        if row["id"] in exclusions:
            dropped["Held for transcript or source-audio quality"] += 1
            continue
        if not row.get("line") or not row.get("openingSegments"):
            dropped["No usable timed opening"] += 1
            continue
        if (
            not row.get("verifiedAt")
            or not row.get("poster")
            or not row.get("video")
            or row.get("duration", 0) <= 0
        ):
            dropped["Missing media evidence"] += 1
            continue
        rowkey, film, cut = source_key(row), media_key(row), sibling_cut(row)
        if rowkey in posts or film in media or (cut and cut in cuts):
            dropped["Duplicate post, asset or cut"] += 1
            continue
        row = enrich_entry(row)
        if row.get("gradingMethod") != "local-rubric":
            dropped[row.get("scoreNote") or "Unscored"] += 1
            continue
        scores, reasons = row["scores"], row["reasons"]
        if (
            len(scores) != 6
            or len(reasons) != 6
            or not all(isinstance(s, int) and 1 <= s <= 5 for s in scores)
        ):
            raise ValueError("Incomplete rubric on " + row["id"])
        row["discoveryUrls"] = sorted(
            set(row["discoveryUrls"]) | agencies[row["sourcePostId"]]
        )
        published.append(row)
        posts.add(rowkey)
        media.add(film)
        if cut:
            cuts.add(cut)
    print("Scored new films:", len(published), "| editorial collection:", len(seed))
    for state, count in dropped.most_common():
        print(f"  {count}  {state}")
    if len(published) < args.minimum:
        sys.exit(f"Kept existing catalog. Minimum new scored records: {args.minimum}")
    published.sort(key=lambda row: (row.get("date") or "", row["id"]), reverse=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp = args.output.with_suffix(".part")
    temp.write_text(
        json.dumps(published, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    temp.replace(args.output)
    if args.output.resolve() == (app / "data/catalog.json").resolve():
        subprocess.run([sys.executable, str(app / "scripts/refresh-company-marks.py")], check=True)


if __name__ == "__main__":
    main()
