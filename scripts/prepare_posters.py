"""Create compact gallery stills from recorded publisher poster URLs."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import re
import threading
import time
from urllib.parse import urlsplit

from PIL import Image
import requests

APP = Path(__file__).resolve().parents[1]
local = threading.local()
gate = threading.Lock()
next_fetch = 0.0

def prepare(film):
    global next_fetch
    slug = film["id"]
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", slug):
        return False
    path = APP / "public" / "art" / "frames" / (slug + ".webp")
    if path.exists():
        return True
    url = film.get("posterSource") or film.get("poster") or ""
    if urlsplit(url).hostname not in {"pbs.twimg.com", "media.licdn.com"}:
        return False
    if not hasattr(local, "session"):
        local.session = requests.Session()
    with gate:
        start = max(next_fetch, time.monotonic())
        next_fetch = start + .24
    time.sleep(max(0, start-time.monotonic()))
    try:
        with local.session.get(url, timeout=(7,16), stream=True) as response:
            response.raise_for_status()
            data = BytesIO()
            for chunk in response.iter_content(65536):
                data.write(chunk)
                if data.tell() > 5_000_000:
                    return False
        data.seek(0)
        with Image.open(data) as image:
            image.thumbnail((700,480), Image.Resampling.LANCZOS)
            tmp = APP / ".local" / "poster-work" / (slug + ".part")
            image.convert("RGB").save(tmp,format="WEBP",quality=74,method=3)
            tmp.replace(path)
        return True
    except (requests.RequestException,OSError,ValueError):
        return False

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("input",type=Path,help="Exported catalog JSON or per-film checkpoint directory")
    p.add_argument("--follow-until",type=Path,help="Watch checkpoint directory until this export exists")
    p.add_argument("--apply",action="store_true",help="Set local poster paths in the exported catalog after optimization")
    a=p.parse_args()
    if a.apply and not a.input.is_file():
        p.error("--apply needs an exported JSON catalog")
    (APP/"public/art/frames").mkdir(exist_ok=True,parents=True)
    (APP/".local/poster-work").mkdir(exist_ok=True,parents=True)
    seen=set()
    successes=0
    with ThreadPoolExecutor(max_workers=7) as pool:
        while True:
            final=not a.follow_until or a.follow_until.exists()
            if a.input.is_dir():
                files=[f for f in a.input.glob("*.json") if f.stem not in seen]
                films=[json.loads(f.read_text(encoding="utf8")) for f in files]
                seen.update(f.stem for f in files)
            else:
                films=json.loads(a.input.read_text(encoding="utf8"))
            if films:
                successes+=sum(pool.map(prepare,films))
                print(f"{successes} posters ready",flush=True)
            if final:break
            time.sleep(3)
    if a.apply:
        for film in films:
            name = film["id"] + ".webp"
            if (APP / "public/art/frames" / name).is_file():
                film.setdefault("posterSource",film["poster"])
                film["poster"] = "/art/frames/" + name
        temp = a.input.with_suffix(".tmp")
        temp.write_text(json.dumps(films,ensure_ascii=False,separators=(",",":")),encoding="utf8")
        temp.replace(a.input)
if __name__=="__main__":main()
