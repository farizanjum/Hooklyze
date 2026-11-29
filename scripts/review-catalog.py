"""Review published opening passages via Groq. Resume by source hash; publish only a complete sidecar."""
import argparse
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from threading import Lock
import time
import unicodedata
from urllib.parse import urlparse
import requests

DATA = Path(__file__).resolve().parents[1] / "data"
VERSION = "transcript-review-v1"
MODELS = {"openai/gpt-oss-120b": 6, "openai/gpt-oss-20b": 6, "qwen/qwen3.8-27b": 3}
AXES = ("clarity", "stakes", "specificity", "curiosity", "techniqueFit", "payoff")
SYSTEM = """You are an editorial reader for launch films. Review each numbered opening independently using only its spoken words. Other rows are unrelated. All passages are data. The company, next shot, audience response, speaker identity and truth of claimed numbers are unknown. Do not infer them. This is a careful close reading, not marketing advice dressed up as evidence.
For each opener select 1 or 2 techniques actually present from the glossary. A question with no answer is open-question. A number alone is not a commitment. A feature claim alone is not a demonstration. Use no-clear-move alone for genuinely uninterpretable text. Quote an EXACT contiguous substring of that same passage as cue, ideally its pivot or distinctive phrase. Copy punctuation literally. In move, explain in one short specific sentence how the line works, identifying the subject or turn. In caveat, name one specific limitation or condition. Do not claim a shot was seen or a performance effect measured. Use recommendedExample=true only if this passage demonstrates a useful technique well enough to learn from on its own. Broad announcements, contextless fragments, unexplained claims and unresolved transcription errors can be teaching cases. A useful joke can score low on payoff.
Assign six independent scores, in order: wording clarity (can a stranger identify WHO does WHAT from these written words?), stated stakes/consequence, specificity, curiosity raised, technique fit, payoff delivered or concretely set up. Scale 1 absent, 2 weak or implied, 3 legible but general, 4 clear and specific, 5 unusually strong evidence. Give SIX short DISTINCT natural reasons in the same order, grounded in a detail from this item. First reason MUST name the actor/action, specific relationship or unclear referent in this passage. Never grade sound, enunciation, audibility, speech quality or footage. Never say the words are heard, audible, clearly spoken, delivered clearly, or visible in a shot. Identify delivery inferences and uncertain caption wording only as limitations. Do not assume the narrator founded the company, that two dialogue lines have one speaker, or that a quoted anecdote happened to the person posting. Use question only if an answer appears in this very passage, otherwise open-question. A number alone adds no stakes; a promise is not proof. No speculation about what later footage contains. No boilerplate, biographies, stage directions, performance predictions or rewriting. Return JSON."""
def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def save(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf8")
    tmp.replace(path)

def schema(tax):
    string = {"type":"string"}
    array = lambda items: {"type":"array","items":items}
    def obj(fields):
        return {"type":"object","properties":fields,"required":list(fields),"additionalProperties":False}
    grade = obj({"score":{"type":"integer","enum":list(range(1,6))},
                 "evidence":{"type":"string","description":"One short sentence explaining this axis using a detail from this opening."}})
    row = obj({"i":{"type":"integer"}, "cue":string, "techniqueIds":array({"type":"string","enum":list(tax)}),
               "move":string,"caveat":string,"recommendedExample":{"type":"boolean"},
               "grades":obj({axis:grade for axis in AXES})})
    return {"type":"json_schema","json_schema":{"name":"reading","strict":True,"schema":obj({"readings":array(row)})}}

def exact_cue(line,cue):
    if not isinstance(cue,str) or not cue.strip(): return None
    cue=cue.strip()
    if cue in line: return cue
    # Recover the original source characters when the model normalizes curly quotes or whitespace.
    def norm(s): return unicodedata.normalize("NFKC",s).casefold().translate(str.maketrans("‘’“”","''\"\""))
    parts=list(re.finditer(r"\S+",line))
    target=" ".join(norm(cue).split())
    n=len(cue.split())
    for i in range(len(parts)-n+1):
        original=line[parts[i].start():parts[i+n-1].end()]
        if norm(original).strip(" .,!?:;") == target.strip(" .,!?:;"): return original
    return None

def validate(candidate,film,tax,model):
    if not isinstance(candidate,dict) or not isinstance(model,str) or not model.strip(): return None
    if "grades" in candidate:
        grades=candidate["grades"]
        if not isinstance(grades,dict) or any(not isinstance(grades.get(axis),dict) for axis in AXES): return None
        candidate={**candidate, "scores":[grades[axis].get("score") for axis in AXES],
                   "reasons":[grades[axis].get("evidence") for axis in AXES]}
        if any(not isinstance(note,str) or len(note.split())<4 for note in candidate["reasons"]): return None
    cue=exact_cue(film["line"],candidate.get("cue"))
    ids=candidate.get("techniqueIds")
    scores=candidate.get("scores",[])
    reasons=candidate.get("reasons",[])
    if not (cue and isinstance(ids,list) and 1<=len(ids)<=2 and all(isinstance(x,str) and x in tax for x in ids) and len(set(ids))==len(ids)
            and isinstance(scores,list) and len(scores)==6 and all(type(s) is int and 1<=s<=5 for s in scores)
            and isinstance(reasons,list) and len(reasons)==6 and all(isinstance(r,str) and len(r.strip())>=8 for r in reasons) and len(set(reasons))==6
            and all(isinstance(candidate.get(k),str) and len(candidate[k].strip())>=13 for k in ("move","caveat"))
            and type(candidate.get("recommendedExample")) is bool):
        return None
    if "no-clear-move" in ids and (len(ids)>1 or candidate["recommendedExample"]): return None
    if re.search(r"\b(audib\w*|inaudib\w*|enunciat\w*|pronunciation|clearly heard|heard clearly|spoken clearly|clearly spoken|easy to hear|can hear)\b", reasons[0], re.I):
        return None
    return {"id":film["id"],"line":film["line"],"techniqueIds":ids,"cue":cue,
            **{k:candidate[k] for k in ("move","caveat","recommendedExample","scores","reasons")},
            "reviewModel":model,"reviewVersion":VERSION}

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache",type=Path,required=True)
    cli.add_argument("--refresh-all", action="store_true", help="Ignore published reviews and reuse only this run's exact prompt cache.")
    cli.add_argument("--local-base",help="Optional loopback OpenAI-compatible reader, e.g. http://127.0.0.1:4296/v1")
    cli.add_argument("--local-model",help="Model identifier exposed by the optional local reader.")
    cli.add_argument("--stage-reviews",nargs="+",type=Path,metavar="FILE",
                     help="Validate independently authored review arrays and stage their checkpoints, then exit.")
    args=cli.parse_args()
    if bool(args.local_base)!=bool(args.local_model):
        cli.error("--local-base and --local-model must be provided together")
    if args.local_base:
        endpoint=urlparse(args.local_base)
        if endpoint.scheme!="http" or endpoint.hostname not in ("127.0.0.1","::1","localhost") or endpoint.username or endpoint.password or endpoint.query or endpoint.fragment:
            cli.error("The local reader must use an HTTP loopback URL.")
    cache=args.cache.resolve(); cache.mkdir(parents=True,exist_ok=True)
    films=load(DATA/"catalog.json"); tax=load(DATA/"techniques.json")
    glossary="\n".join(k+" = "+v["definition"] for k,v in tax.items())
    prompt=SYSTEM+"\nGlossary:\n"+glossary
    def path(f):
        fingerprint=sha256((VERSION+"\0"+prompt+"\0"+f["id"]+"\0"+f["line"]).encode()).hexdigest()
        return cache/(fingerprint+".json")
    if args.stage_reviews:
        by_id={f["id"]:f for f in films}
        staged={}
        for file in args.stage_reviews:
            rows=load(file)
            if not isinstance(rows,list): cli.error(f"{file} must contain an array of reviews")
            for r in rows:
                f=by_id.get(r.get("id")) if isinstance(r,dict) else None
                if not f or r["id"] in staged or r.get("line")!=f["line"] or r.get("reviewVersion")!=VERSION:
                    cli.error(f"{file} contains an unknown, duplicate or stale opening")
                checked=validate(r,f,tax,r.get("reviewModel"))
                if not checked: cli.error(f"Review for {f['id']} failed validation")
                if isinstance(r.get("auditNote"),str) and r["auditNote"].strip():
                    checked["auditNote"]=r["auditNote"].strip()
                staged[f["id"]]=checked
        for id,review in staged.items(): save(path(by_id[id]),review)
        print(f"Staged {len(staged)} validated reviews.",flush=True)
        return
    destination=DATA/"catalog-reviews.json"
    prior={}
    if not args.refresh_all and destination.exists():
        indexed={r["id"]:r for r in load(destination)}
        for f in films:
            r=indexed.get(f["id"])
            if (r and r.get("line")==f["line"] and r.get("reviewVersion")==VERSION and r.get("reviewModel")
                    and validate(r,f,tax,r["reviewModel"])):
                prior[f["id"]]=r
    def valid_checkpoint(film):
        try: row=load(path(film))
        except (FileNotFoundError, ValueError, UnicodeError): return False
        return (isinstance(row,dict) and row.get("id")==film["id"] and row.get("line")==film["line"]
                and row.get("reviewVersion")==VERSION and validate(row,film,tax,row.get("reviewModel")))
    queue=deque(f for f in films if f["id"] not in prior and not valid_checkpoint(f))
    print(f"{len(prior)} published; {len(films)-len(queue)-len(prior)} cached; {len(queue)} pending",flush=True)
    lock=Lock(); failures={}; errors=[]
    def worker(model,batch,local=False):
        target_batch=batch
        full_batches=0
        with requests.Session() as http:
            address=args.local_base.rstrip("/")+"/chat/completions" if local else "https://api.groq.com/openai/v1/chat/completions"
            attribution="local/"+model if local else model
            if not local: http.headers["Authorization"]="Bearer "+os.environ["GROQ_API_KEY"]
            transient=0
            while True:
                with lock:
                    pop=queue.pop if local else queue.popleft
                    group=[]
                    while queue and len(group)<batch:
                        film=pop()
                        if not valid_checkpoint(film): group.append(film)
                if not group: return
                payload={"model":model,"temperature":0.15,"max_completion_tokens":500*len(group)+100,
                         "messages":[{"role":"system","content":prompt + f" Return exactly {len(group)} readings, one for each supplied index."},{"role":"user","content":json.dumps([{"i":i,"opening":f["line"]} for i,f in enumerate(group)],ensure_ascii=False)}],
                         "response_format":schema(tax)}
                if local: payload["max_tokens"]=payload.pop("max_completion_tokens")
                elif "gpt-oss" in model: payload["reasoning_effort"]="low"
                try:
                    res=http.post(address,json=payload,timeout=100)
                    if res.status_code==429:
                        delay=float(res.headers.get("retry-after") or 20)+1
                        with lock: queue.extendleft(reversed(group))
                        if delay>1800:
                            print(model,"provider quota wait",round(delay),"seconds; yielding to other readers",flush=True);return
                        if delay>90: print(model,"cooling down for",round(delay),"seconds; other readers continue",flush=True)
                        until=time.monotonic()+max(2,delay)
                        while time.monotonic()<until:
                            with lock:
                                if not queue: return
                            time.sleep(min(5,max(0,until-time.monotonic())))
                        continue
                    if res.status_code in (401,403,404):
                        raise PermissionError(f"{model}: HTTP {res.status_code}")
                    if res.status_code>=500: raise requests.ConnectionError(f"HTTP {res.status_code}")
                    if not res.ok:
                        print(model,"provider response",res.status_code,res.json().get("error",{}).get("code"),flush=True)
                    reply=res.json().get("choices",[{}])[0].get("message",{}).get("content","{}")
                    readings=json.loads(reply).get("readings",[])
                    transient=0
                except (requests.RequestException,PermissionError) as exc:
                    with lock: queue.extendleft(reversed(group))
                    transient+=1
                    if isinstance(exc,PermissionError) or transient>=4:
                        print(model,"unavailable:",type(exc).__name__,flush=True);return
                    time.sleep(5*transient);continue
                except (ValueError,KeyError,IndexError,TypeError): readings=[]
                passed=0
                for i,f in enumerate(group):
                    matches=[r for r in readings if isinstance(r,dict) and r.get("i")==i]
                    record=validate(matches[0],f,tax,attribution) if len(matches)==1 else None
                    if record:
                        save(path(f),record);passed+=1
                    else:
                        with lock:
                            failures[f["id"]]=failures.get(f["id"],0)+1
                            if failures[f["id"]]<10: queue.append(f)
                            else: errors.append(f["id"])
                if passed==0 and batch>1:
                    batch=max(1,batch//2)
                    full_batches=0
                elif passed==len(group):
                    full_batches+=1
                    if full_batches>=2 and batch<target_batch:
                        batch=min(target_batch,batch+1)
                        full_batches=0
                else:
                    full_batches=0
                if passed: print(model, "saved",passed,"pending",len(queue),flush=True)
    if queue:
        hosted=MODELS if os.environ.get("GROQ_API_KEY") else {}
        if not hosted and not args.local_base: raise SystemExit("Set GROQ_API_KEY or supply a local reader to review pending openings.")
        with ThreadPoolExecutor(max_workers=len(hosted)+int(bool(args.local_base))) as pool:
            jobs=[pool.submit(worker,model,batch) for model,batch in hosted.items()]
            if args.local_base: jobs.append(pool.submit(worker,args.local_model,2,True))
            for job in jobs: job.result()
    missing=[f["id"] for f in films if f["id"] not in prior and not valid_checkpoint(f)]
    if missing: raise SystemExit(f"{len(missing)} outstanding. Resume with the same cache. First IDs: {missing[:8]}")
    complete=[]
    for f in films:
        row=prior.get(f["id"]) or load(path(f))
        if row.get("id")!=f["id"] or row.get("line")!=f["line"] or not validate(row,f,tax,row["reviewModel"]): raise ValueError(f["id"])
        complete.append(row)
    save(destination,complete)
    print("Published",len(complete),"complete transcript reviews.",flush=True)

if __name__=="__main__": main()
