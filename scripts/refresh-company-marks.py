"""Refresh the archive's local company marks. Requires requests and Pillow."""
import base64
import hashlib
import json
import subprocess
import re
import time
import tempfile
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "public/art/marks"
SHARED = {"x.com", "github.com", "github.io", "twitter.com", "linkedin.com", "youtu.be",
          "youtube.com", "apps.apple.com", "t.co", "huggingface.co", "ycombinator.com"}
# Some launch URLs point to a product microsite. Show the company named on the card.
COMPANY_SITES = {"Airtable": "airtable.com", "AgentMail": "agentmail.to", "Rippling": "rippling.com",
                 "OpenAI": "openai.com", "Eleven Labs": "elevenlabs.io"}

def domain(film):
    address = film.get("productUrl") or ""
    host = COMPANY_SITES.get(film["company"], (urlsplit(address).hostname or "").removeprefix("www."))
    if not re.fullmatch(r"[a-z0-9.-]+[.][a-z]{2,}", host):
        return None
    if any(host == name or host.endswith("." + name) for name in SHARED):
        return None
    return host

def download_mark(host, url, params=None):
    try:
        # Failed lookups return a generic image with a 404. Never store it.
        with requests.get(url, params=params, timeout=(5, 8), stream=True) as response:
            if response.status_code != 200:
                return None
            data = response.raw.read(1024 * 1024 + 1)
        if len(data) > 1024 * 1024:
            return None
        return save_image(host, data)
    except (requests.RequestException, OSError, ValueError):
        return None

def fetch_mark(host):
    mark = download_mark(host, "https://icons.duckduckgo.com/ip3/" + host + ".ico")
    if mark:
        return mark
    for name in (host, "www." + host):
        mark = download_mark(host, "https://www.google.com/s2/favicons", {"domain": name, "sz": 128})
        if mark:
            return mark
    return None

# Known hosting-provider default, shared by unrelated sites.
DEFAULT_ICONS = {
    "ac5f4f637d65e06113989570fcd3d38fa3bbd4fb0f1f22d6d76ee8d33766734f",
    "0873cc47387b5ca5db52ad52412e816a1f74c964a243723f263190d6f41f1748",
    "73c0e84627ff025a73a3e1dae11b9bbf35210915935cb8a3b7e339774daac8be",
}

def save_image(host, data):
    with Image.open(BytesIO(data)) as source:
        if min(source.size) < 12 or max(source.size) > 2048:
            return None
        image = source.convert("RGBA")
    if not image.getbbox() or len(image.resize((16, 16)).getcolors(256) or []) < 3:
        return None
    image.thumbnail((96, 96), Image.Resampling.LANCZOS)
    output = BytesIO()
    image.save(output, "WEBP", lossless=True)
    if hashlib.sha256(output.getvalue()).hexdigest() in DEFAULT_ICONS:
        return None
    atomic_write(ART / (host + ".webp"), output.getvalue())
    return host

def atomic_write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(path)

def publisher_marks(domains):
    if not domains:
        return set()
    result = subprocess.run(["node", str(ROOT / "scripts/read-company-icons.mjs")],
                            input=json.dumps(sorted(domains)), capture_output=True, check=True, text=True)
    saved = set()
    for domain, uri in json.loads(result.stdout).items():
        kind, encoded = uri.split(",", 1)
        data = base64.b64decode(encoded)
        if "svg+xml" in kind:
            try:
                import cairosvg
                data = cairosvg.svg2png(bytestring=data, output_width=96, output_height=96)
            except (ImportError, OSError, ValueError):
                continue
        try:
            if save_image(domain, data):
                saved.add(domain)
        except (ValueError, OSError):
            continue
    return saved

def main():
    ART.mkdir(parents=True, exist_ok=True)
    films = [film for name in ("hooks", "catalog")
             for film in json.loads((ROOT / f"data/{name}.json").read_text(encoding="utf-8"))]
    sources = {film["id"]: domain(film) for film in films}
    domains = set(sources.values()) - {None}
    available = {h for h in domains if (ART / (h + ".webp")).is_file()
                 and hashlib.sha256((ART / (h + ".webp")).read_bytes()).hexdigest() not in DEFAULT_ICONS}
    cache = ROOT / ".local/mark-retries.json"
    cache.parent.mkdir(parents=True, exist_ok=True)
    retry_after = json.loads(cache.read_text()) if cache.exists() else {}
    now = time.time()
    pending = {h for h in domains - available if retry_after.get(h, 0) <= now}
    with ThreadPoolExecutor(max_workers=12) as pool:
        available.update(host for host in pool.map(fetch_mark, sorted(pending)) if host)
    available.update(publisher_marks(pending - available))
    for host in pending - available:
        retry_after[host] = int(now + 7 * 86400)
    atomic_write(cache, json.dumps({h: t for h, t in retry_after.items() if h in domains - available}).encode())
    index = {key: host for key, host in sources.items() if host in available}
    accounts = json.loads((ROOT / "data/reviewed-brand-accounts.json").read_text(encoding="utf-8"))
    for film in films:
        entry = accounts.get(film["company"])
        if not entry:
            continue
        account = entry["account"]
        source = urlsplit(film.get("source") or "")
        if (source.hostname not in {"x.com", "twitter.com"} or
                not source.path.lower().startswith("/" + account + "/status/")):
            continue
        key = "account-" + account
        if (ART / (key + ".webp")).is_file() or download_mark(key, entry["image"]):
            index[film["id"]] = key
    target = ROOT / "data/company-marks.json"
    atomic_write(target, (json.dumps(index, indent=2, sort_keys=True) + "\n").encode())
    print(f"{len(index)}/{len(films)} films with marks, {len(set(index.values()))} distinct assets", flush=True)

if __name__ == "__main__":
    main()
