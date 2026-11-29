"""Find source-transcript anomalies before enriching a batch; never invent a replacement line."""
from __future__ import annotations

import argparse
from collections import defaultdict
from itertools import combinations
import json
from pathlib import Path
import re
import unicodedata

OUTRO_CUE = re.compile(
    r"\b(?:thank(?:s| you) for (?:watching|listening)|(?:hope|if) you (?:all )?(?:enjoyed|liked) (?:it|(?:the|this|our|my) (?:video|episode|show))"
    r"|(?:end of|ends?) (?:the |this |my |our |today.s |another )?(?:launch |demo )?(?:episode|show|video|film|presentation)"
    r"|(?:see|catch) you (?:guys )?(?:(?:in|on) (?:the |our ))?next (?:one|time|episode|video)"
    r"|(?:like|comment|share).{0,30}?(?:subscribe|hit the bell)|(?:hit|smash|click|tap) (?:the |that )?(?:subscribe|notification|like) (?:button|bell)"
    r"|(?:subtitles?|captions?|translated) (?:by|provided by|courtesy of)|amara\.org)\b", re.I)


def words(line):
    return tuple(re.findall(r"\w+", unicodedata.normalize("NFKC", line).casefold()))


def suspicious_phrase(line):
    found = OUTRO_CUE.search(" ".join(line.split()[:55]))
    if found:
        return f"Closing or caption language at the purported opening (“{found.group()}”). Check against time zero in the publisher film."
    sents = [words(s) for s in re.split(r"[.!?。！？]+", line) if len(words(s)) >= 3]
    if len(sents) >= 2 and len(set(sents)) == 1:
        return "The entire reported speech repeats the same sentence. Confirm the first line independently."
    return ""


def audit(rows, confirmed_ids=()):
    """Return a review manifest. Same-company trailers are recorded separately from cross-company duplicates."""
    excluded, seen, shingles, pairs = {}, {}, defaultdict(list), set()
    duplicate_groups, timing_flags = [], []
    confirmed = set(confirmed_ids)
    for row in rows:
        rid, line = row["id"], row.get("line")
        if not line:
            continue
        tok = words(line)
        reason = suspicious_phrase(line)
        if reason and rid not in confirmed:
            excluded[rid] = reason
        segments = row.get("openingSegments") or []
        if segments:
            start = segments[0].get("start")
            end = segments[0].get("end")
            count = len(words(segments[0].get("text") or ""))
            if isinstance(start, (int, float)) and isinstance(end, (int, float)) and end-start >= 10 and count / (end-start) < .7:
                timing_flags.append(rid)
                if rid not in confirmed:
                    excluded.setdefault(rid, "The first source cue covers a long span with sparse speech. Check the actual speech onset before publishing.")
        if len(tok) < 5:
            continue
        grams = {tok[i:i+5] for i in range(len(tok)-4)}
        for gram in grams:
            for other in shingles[gram]:
                pairs.add(tuple(sorted([other, rid])))
            shingles[gram].append(rid)
        seen[rid] = (tok, grams, row)
    for left, right in sorted(pairs):
        lt, lg, lr = seen[left]
        rt, rg, rr = seen[right]
        exact = lt == rt
        overlap = len(lg & rg) / len(lg | rg)
        if not exact and (min(len(lt), len(rt)) < 12 or overlap < .82):
            continue
        same_company = str(lr.get("company") or "").casefold() == str(rr.get("company") or "").casefold()
        duplicate_groups.append({"ids": [left,right], "exact": exact, "shingleOverlap": round(overlap, 3), "sameCompany": same_company})
        if not same_company:
            for rid, other in [(left,right),(right,left)]:
                if rid not in confirmed:
                    excluded.setdefault(rid, f"The reported opening is nearly identical to {other}, a different company. Confirm both source films.")
    return {"exclusions": excluded, "repeatedOpenings": duplicate_groups, "sparseFirstCues": timing_flags}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    rows = [json.loads(f.read_text(encoding="utf8")) for f in sorted(args.rows.glob("*.json"))]
    report = audit(rows)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf8")
    print(json.dumps({"scanned":len(rows), "withheld":len(report["exclusions"]), "repeatedPairs":len(report["repeatedOpenings"]), "timingFlags":len(report["sparseFirstCues"])}))


if __name__ == "__main__":
    main()
