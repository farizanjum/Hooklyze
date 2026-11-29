"""Score cues in an English spoken opening. Run with --help for batch usage."""
from __future__ import annotations

import argparse
from collections import Counter
from functools import lru_cache
import json
from pathlib import Path
import re
import tempfile
from audit_openings import audit, suspicious_phrase

VERSION = "spoken-cues-1.0"
WORD = re.compile(r"\d+(?:[.,]\d+)*|[^\W\d_]+(?:[’'-][^\W\d_]+)*|[^\s\w]", re.UNICODE)
SENTENCE = re.compile(r"[^.!?…]+[.!?…]*")
GENERIC = set("thing things something everything anyone future innovation world way ways stuff platform solution solutions technology tech product products company companies next today idea ideas time times people person lot lots guy guys everyone something kind kinds sort day moment announcement".split())
AUX = set("am is are was were be been being do does did doing have has had having can could will would should must may might going introducing introduce unveiling pleased excited announce announcing called seems look looks mean means think thinks say says said know knows want wants wanna need needs got get gets getting like likes".split())
FILLER = set("oh hey hi hello bonjour hola ciao howdy yeah okay ok yep well um uh ah mm hmm wow thanks thank you right actually basically".split())
PRONOUN = re.compile(r"\b(?:you|your|we|our|I|my|he|she|they|their|me|us)\b", re.I)
ROLE = re.compile(r"\b(?:buyers?|nurses?|drivers?|developers?|founders?|teams?|customers?|engineers?|students?|teachers?|workers?|creators?|designers?|viewers?|editors?|patients?|builders?|lawyers?|parents?|users?|operators?|managers?|business owners?|sellers?|investors?|doctors?|employees?|recruiters?|analysts?)\b", re.I)
RISK = re.compile(r"\b(?:costs?|costly|expensive|bill(?:s|ing)?|fees?|burn(?:s|ed|ing)?|wast(?:e|es|ed|ing)|los(?:e|es|ing|t|s)|fail(?:s|ed|ure|ing)?|breaks?|broke|broken|miss(?:es|ed|ing)?|errors?|risk(?:s|y)?|leak(?:s|ed|ing)?|fired|stuck|reject(?:s|ed|ion)?|slow(?:er|est)?|scam(?:s|med)?|fraud|painful|manual(?:ly)?|wait(?:s|ing|ed)?|struggl(?:e|ing|ed)|overpay(?:ing)?|threats?|harm|danger(?:ous)?|outage|blocked|late|debt|tedi(?:um|ous))\b", re.I)
GAIN = re.compile(r"\b(?:save(?:s|d)?|saving|earn(?:s|ed|ing)?|profit(?:s|able)?|faster|cheaper|recover(?:s|ed)?|cut(?:s)?|protect(?:s|ed)?|avoid(?:s|ed)?|reduce[sd]?|eliminat(?:e|es|ed)|prevent(?:s|ed)?|free up|pay(?:s|ing)? back)\b", re.I)
QUANTITY = re.compile(r"(?<![\w])(?:[$£€]\s*)?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|[kKmMbB](?=\b)|x(?=\b)))?(?:\s+(?:million|billion|thousand|hundred|seconds?|minutes?|hours?|days?|weeks?|years?|months?|times?|people|users?|customers?|dollars?|percent|builders?|steps?))?|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|a hundred|hundreds|thousands|millions|billions)\s+(?:seconds?|minutes?|hours?|days?|weeks?|years?|months?|times?|people|users?|customers?|dollars?|percent|builders?|steps?)\b", re.I)
TURN = re.compile(r"\b(?:but|until|turns? out|except|yet|instead|the catch|the problem|plot twist|even though|despite|what happened next)\b", re.I)
PAYOFF = re.compile(r"\b(?:so (?:that |you |we |your |anyone |they |it )|lets? (?:you|us|teams?|users?|anyone|people)|allows? (?:you|us|teams?|users?|anyone|people)|helps? (?:you|us|teams?|users?|anyone|people)|without|instead of|no longer|no more|now you can|now we can|all (?:you|we) (?:have to|need to))\b", re.I)
REVEAL = re.compile(r"\b(?:introducing|introduce|meet|announcing|unveiling|we(?:'re|’re| are) launching|we (?:just )?(?:built|launched|released)|say hello to)\b", re.I)
DEMO = re.compile(r"\b(?:watch (?:this|me|what|how)|let me show|let's (?:try|see|build)|here(?:'s|’s| is) (?:how|what)|look at (?:this|what)|i(?:'ll|’ll| will) show|see (?:how|what)|check this out)\b", re.I)
CONFESS = re.compile(r"\b(?:i|we) (?:used to|was wrong|were wrong|lied|thought|believed|didn(?:'|’)t realize|can(?:'|’)t believe|never expected|have to admit|made a mistake)\b", re.I)
ANALOGY = re.compile(r"\b(?:it(?:'s|’s| is) (?:a bit |kind of )?like|think of .{2,35}? as|the equivalent of|imagine .{2,42}? (?:but|for)|just like)\b", re.I)
BOLD = re.compile(r"\b(?:first(?:-ever)?|only|biggest|fastest|most|smallest|largest|every|never|nobody|no one|always|anyone)\b", re.I)
DIRECT_Q = re.compile(r"^(?:(?:well|okay|so|hey)[, ]+)?(?:what|why|how|who|when|where|which|would you|have you|do you|did you|can you|could you|is (?:this|that|there))\b", re.I)
TEASE = re.compile(r"\b(?:what if|what happens|guess what|the secret|the trick|one question|here(?:’s|'s| is) why|nobody knows|ever wondered|ever wonder|something strange)\b", re.I)
CAPTION_ONLY = re.compile(r"^(?:[\s\[\](),.!?♪♫*-]*(?:music|applause|laughter|silence|inaudible|no speech|instrumental|sound effect|foreign language)[\s\[\](),.!?♪♫*-]*)+$", re.I)
GREETING = re.compile(r"^(?:hi|hello|hey|bonjour|hola|ciao|howdy|good (?:morning|evening|afternoon)|welcome)\b", re.I)
SMALL_TALK = re.compile(r"^(?:(?:hi|hello|hey|bonjour|hola|ciao|howdy)(?: (?:there|again|everyone|folks|guys|all))?|(?:it is |it’s |it's )?(?:a pleasure|great|nice|good|lovely) (?:to see|seeing|to meet|meeting) (?:you|everyone)(?: all)?(?: again)?|[\w’-]+(?: [\w’-]+){0,3} here|(?:i'm|i’m|i am|my name is) (?:[\w’-]+ ){0,2}[\w’-]+|good (?:morning|afternoon|evening)(?: everyone)?)\W*$", re.I)
COMMITMENT = re.compile(r"\b(?:raised|funding|invest(?:ed|ing|ment)?|bet(?:ting)?|spent|spending|paid|paying)\b", re.I)
OUTRO = re.compile(r"^(?:(?:please |like,? |and |now |thanks[,.! ]*|thank you[,.! ]*)?(?:like(?: and|,)|subscribe|for watching|subtitles? (?:by|provided by).*)[\s,.!&]*)+$", re.I)


@lru_cache(maxsize=1)
def language_model():
    from py3langid.langid import LanguageIdentifier, MODEL_FILE
    return LanguageIdentifier.from_model_file(MODEL_FILE, norm_probs=True)


@lru_cache(maxsize=1)
def tagger():
    from nltk.tag import PerceptronTagger
    return PerceptronTagger()


class Wording:
    def __init__(self, line):
        self.line = line
        self.spans = list(WORD.finditer(line))
        self.words = [m.group() for m in self.spans]
        tagged = tagger().tag(self.words)
        self.nouns = [i for i, (w, t) in enumerate(tagged) if t.startswith("NN") and w.lower() not in GENERIC | FILLER and len(w) > 1]
        self.verbs = [i for i, (w, t) in enumerate(tagged) if t.startswith("VB") and w.lower() not in AUX | FILLER
                      and not (i > 0 and w.istitle() and self.words[i-1].isalpha())]
        self.independent = any(t.startswith("VB") or t == "MD" for _, t in tagged)
        self.named = [i for i, (w, t) in enumerate(tagged) if t in ("NNP", "NNPS") and i in self.nouns]
        self.clauses = [m.group().strip() for m in SENTENCE.finditer(line) if m.group().strip()]
        self.first = self.clauses[0] if self.clauses else line
        self.question = next((s for s in self.clauses if s.endswith("?") or DIRECT_Q.search(s)), "")
        self.role = ROLE.search(line)
        self.quantity = QUANTITY.search(line)
        self.risk = RISK.search(line)
        self.gain = GAIN.search(line)
        self.turn = TURN.search(line)
        self.benefit = PAYOFF.search(line)
        self.commitment = COMMITMENT.search(line) if self.quantity else None
        self.goal = next((i for i in range(len(tagged)-1) if tagged[i][1] == "TO" and tagged[i+1][1] == "VB"
                          and i+1 in self.verbs and self.words[max(0, i-1)].lower() not in {"want","wants","need","needs","have","has","used","going","about","like","love","pleasure"}), None)
        self.demo = DEMO.search(line)
        self.tease = TEASE.search(line)
        self.actor = self.role or PRONOUN.search(line)
        self.social_only = bool(GREETING.search(self.first)) and all(SMALL_TALK.fullmatch(s) for s in self.clauses)

    def quote(self, cue=None, size=7):
        """Quote a small contiguous piece of the source around the observed cue."""
        if isinstance(cue, re.Match):
            pos = cue.start()
        elif isinstance(cue, str):
            pos = max(0, self.line.find(cue))
        elif isinstance(cue, int):
            pos = self.spans[cue].start()
        else:
            pos = 0
        segment = next((m for m in SENTENCE.finditer(self.line) if m.start() <= pos < m.end()), None)
        offset = segment.start() if segment else 0
        source = segment.group() if segment else self.line
        words = list(re.finditer(r"\S+", source))
        if not words:
            return "the opening"
        center = next((i for i, m in enumerate(words) if m.end() > pos - offset), 0)
        start = max(0, min(center - 2, len(words) - size))
        end = min(start + size, len(words))
        if len(words) - end <= 2:
            end = len(words)
        while 0 < start < center and words[start].group().strip(",").lower() in {"and", "or", "but", "the", "to", "of"}:
            start += 1
        excerpt = source[words[start].start():words[end - 1].end()].strip(" ,;:!.?\n\"“”")
        if end < len(words):
            excerpt = re.sub(r"(?:\s+(?:and|or|the|a|an|is|are|of|to|for|but|that|with|in|on|from|at|as|which|your|our|their|by))+$", "", excerpt, flags=re.I) + "…"
        return f"“{excerpt}”"

    @property
    def noun(self):
        return self.nouns[0] if self.nouns else None

    @property
    def verb(self):
        return self.verbs[0] if self.verbs else None


def infer_pattern(w):
    first = w.first
    for pattern, detector in [("Demonstration", DEMO), ("Confession", CONFESS), ("Analogy", ANALOGY), ("Product reveal", REVEAL)]:
        match = detector.search(first)
        if match:
            return pattern, match
    if w.question and (w.question == first or first.lower() in ("hey.", "okay.", "so.")):
        return "Question", w.question
    if RISK.search(first):
        return "Problem-first", w.risk
    if BOLD.search(first):
        return "Bold claim", BOLD.search(first)
    if QUANTITY.search(first):
        return "Number-first", w.quantity
    if GREETING.search(first) or re.match(r"^(i'm|i’m|my name is)\b", first, re.I):
        return "Introduction", first
    if w.turn:
        return "Contrast", w.turn
    if w.question:
        return "Question", w.question
    return "Direct statement", first


def rate(w):
    if w.social_only:
        greeting = w.quote(w.first)
        who = next((s for s in w.clauses if re.search(r"\bhere[.!?]?$|^(?:I’m|I'm|My name is)\b", s, re.I)), "")
        return "Introduction", [
            (3 if who else 2, f"{w.quote(who) if who else greeting} introduces {'the speaker' if who else 'a greeting'}. We still haven’t heard who the product helps or what happened."),
            (1, f"{greeting} welcomes the viewer; this first beat leaves any gain or loss unstated."),
            (2 if who else 1, f"{w.quote(who) if who else greeting} gives {'a name' if who else 'a greeting'} rather than a checkable product detail."),
            (1, f"{greeting} starts a conversation. There is no explicit question for the next shot yet."),
            (3, f"{greeting} is a recognizable speaker introduction."),
            (1, f"After {greeting}, the viewer still needs a reason to watch this particular launch."),
        ]
    answers = []
    concrete = bool(w.nouns)
    act = bool(w.verbs)
    anchor = w.role or w.noun
    if concrete and w.independent:
        clarity = 4 if act or w.role else 3
        if act and w.role and len(w.first.split()) <= 20:
            clarity = 5
        if len(w.first.split()) > 30:
            clarity -= 1
        why = f"{w.quote(anchor)} names {'an audience or role' if w.role else 'a subject'} the listener can follow."
        if len(w.first.split()) > 30:
            why += " The long first sentence makes the setup harder to hold."
    elif w.independent:
        clarity, why = 2, f"{w.quote(w.verb)} gives us a sentence, but a cold listener still has to supply the subject or object."
    else:
        clarity, why = 2 if concrete else 1, f"{w.quote()} reads as a fragment here. The surrounding shot may supply the missing action."
    answers.append((clarity, why))

    stake = w.risk or w.gain
    if stake:
        local = next((s for s in w.clauses if stake.group().lower() in s.lower()), w.line)
        attached_amount = bool(QUANTITY.search(local))
        score = min(5, 3 + int(bool(ROLE.search(local) or PRONOUN.search(local) or attached_amount)) + int(attached_amount))
        direction = "a possible cost or point of friction" if w.risk else "a possible gain"
        why = f"{w.quote(stake)} names {direction}." + (" The same beat adds a quantity." if attached_amount else " That gives the viewer something to care about.")
    elif w.commitment:
        score, why = 3, f"{w.quote(w.commitment)} signals a commitment of time or money. The listener can ask what that investment buys."
    elif w.benefit:
        score, why = 3, f"{w.quote(w.benefit)} points to a change for the viewer. Its size or cost is still open."
    else:
        score = 2 if w.actor or act else 1
        why = f"{w.quote(w.verb if act else w.noun)} establishes a beat. The words leave what someone might gain or lose to the next shot."
    answers.append((score, why))

    if w.quantity:
        score = 5 if concrete and act else 4
        why = f"{w.quote(w.quantity)} gives the audience a quantity they could check against the film."
    elif concrete and act:
        score = 4 if w.role or len(w.nouns) >= 2 else 3
        why = f"{w.quote(w.verb)} contains an action. The named details in this beat give a filmmaker something to show."
    elif concrete:
        score, why = 3, f"{w.quote(w.noun)} supplies a specific reference. A visible action or comparison would make the claim easier to test."
    else:
        score, why = 1 if not w.independent else 2, f"{w.quote()} leaves few checkable details in the words themselves."
    answers.append((score, why))

    if w.question:
        score = 4 if len(w.question.split()) >= 4 else 3
        if score == 4 and (w.turn or stake or w.quantity):
            score = 5
        why = f"{w.quote(w.question, 9)} puts a question in the listener’s head. The next beat can answer it."
    elif w.turn or w.tease:
        score = 4 if concrete or stake else 3
        why = f"{w.quote(w.tease or w.turn)} signals a missing explanation or a turn. It gives the viewer a reason to hear the follow-up."
    elif w.demo or w.risk:
        score, why = 3, f"{w.quote(w.demo or w.risk)} leaves room for a demonstration or resolution. The listener has to infer the question."
    else:
        score, why = 2, f"{w.quote()} states its point directly. It leaves the next question mostly implicit."
    answers.append((score, why))

    pattern, cue = infer_pattern(w)
    pattern_notes = {
        "Demonstration": "invites the viewer to watch something happen",
        "Confession": "starts with a stated change of mind or admission",
        "Analogy": "frames the idea through a comparison",
        "Product reveal": "announces the thing being introduced",
        "Question": "gives the opening a question-and-answer shape",
        "Problem-first": "puts a point of friction into the opening beat",
        "Bold claim": "puts a quantity or emphatic claim up front",
        "Number-first": "uses a number to frame the setup",
        "Introduction": "asks us to meet the speaker first",
        "Contrast": "sets one idea against the next",
        "Direct statement": "delivers information straight to the viewer",
    }
    score = 3 if pattern == "Direct statement" else 4
    if pattern == "Introduction":
        score = 3 if concrete and act else 2
    elif pattern != "Direct statement" and (w.benefit or (stake and w.quantity)):
        score = 5
    elif not concrete and not act:
        score = 2
    answers.append((score, f"{w.quote(cue)} {pattern_notes[pattern]}."))

    if w.benefit:
        score = min(5, 3 + int(concrete and act) + int(bool(w.quantity or w.role or w.gain)))
        why = f"{w.quote(w.benefit, 9)} points toward what changes for the viewer. The film has a result to demonstrate."
    elif w.goal is not None:
        score, why = (4 if concrete and act else 3), f"{w.quote(w.goal, 9)} names what the action is meant to achieve. The next shot can make that purpose visible."
    elif w.demo:
        score, why = (4 if concrete else 3), f"{w.quote(w.demo, 9)} sets up a demonstration. Delivering that action would pay off the opening."
    elif w.gain:
        score, why = (4 if concrete else 3), f"{w.quote(w.gain, 9)} promises a gain. The next shot can give that claim evidence."
    elif w.question:
        score, why = 3, f"{w.quote(w.question, 9)} gives the film an answer to deliver, while the benefit of that answer stays open."
    else:
        score = 2 if w.independent or concrete else 1
        why = f"{w.quote(w.verb if act else w.noun)} sets the scene. The words have yet to say what the viewer will get to see or do."
    answers.append((score, why))
    return pattern, answers


def language_of(line, supplied):
    declared = str(supplied or "").strip().lower().replace("_", "-")
    if declared and declared not in ("unknown", "und", "auto", "none") and declared not in ("en", "eng", "english") and not declared.startswith("en-"):
        return declared, False
    code, confidence = language_model().classify(line)
    code = str(code)
    if declared in ("en", "eng", "english") or declared.startswith("en-"):
        return ("en", True) if code == "en" or confidence < .85 else (code, False)
    markers = set(re.findall(r"\b[a-z]+\b", line.lower())) & set("i we my our you your the this about have has were are was why what here their they than that from look meet how get need will can there with and to for it".split())
    if code == "en" and (confidence >= .56 or (confidence >= .24 and len(markers) >= 2)):
        return "en", True
    return (code if confidence >= .56 else "und"), False


def abstain(row, note, lang=None):
    row.update(gradingMethod="unscored", scoreSource="No wording score", scoringVersion=VERSION,
               scoreNote=note, scoringLanguage=lang, scores=None, reasons=[], read=None, take=None, fix=None)
    return row


def enrich_entry(entry):
    row = dict(entry)
    if len(row.get("scores") or []) == 6 and (row.get("gradingMethod") == "editorial" or
            (not row.get("stage") and not row.get("gradingMethod") and len(row.get("reasons") or []) == 6)):
        row.setdefault("gradingMethod", "editorial")
        row.setdefault("scoreSource", "Editorial score")
        return row
    line = " ".join(str(row.get("line") or "").split())
    if row.get("openingStatus") in ("no-transcript", "visual-first") or not line:
        return abstain(row, "No confirmed spoken opening is available for a wording score.")
    if not row.get("openingSegments") and row.get("openingStatus") != "source-transcript":
        return abstain(row, "The opening has no timestamped spoken source.")
    suspicious = suspicious_phrase(line)
    if suspicious and not row.get("independentAudioConfirmed"):
        return abstain(row, suspicious)
    tokens = re.findall(r"\b[^\W\d_]+\b", line.lower())
    subscribe_only = "subscribe" in tokens and not set(tokens) - FILLER - {"like", "please", "subscribe", "and", "comment", "share", "watching", "for"}
    if len(tokens) < 3 or not set(tokens) - FILLER or CAPTION_ONLY.fullmatch(line) or OUTRO.fullmatch(line) or subscribe_only:
        return abstain(row, "The transcript contains too little speech to assess six dimensions.")
    # Standalone caption annotations can describe an image or sound instead of spoken dialogue.
    speech = re.sub(r"\[(?:music|applause|laughter|inaudible|silence|sound effect)[^\]]*\]|[♪♫]+", " ", line, flags=re.I)
    speech = " ".join(speech.split())
    if len(set(re.findall(r"\b[^\W\d_]+\b", speech.lower())) - FILLER) < 2:
        return abstain(row, "Caption markers or repeated filler leave too little distinct wording.")
    language, supported = language_of(speech[:1200], row.get("language"))
    if not supported:
        return abstain(row, "The wording is outside the English rubric, or its language is too uncertain to grade.", language)
    # Evaluate the beginning even when a publisher bundles a long passage as a single transcript segment.
    head = speech.split()
    assessed = " ".join(head[:96])
    w = Wording(assessed)
    inferred, answers = rate(w)
    scores, reasons = map(list, zip(*answers))
    weak = min(range(6), key=lambda i: (scores[i], (1, 0, 3, 4, 5, 2)[i]))
    around = w.quote(w.verb if w.verbs else w.noun)
    fixes = [
        f"Try putting the person or thing doing the work just before {around}. Then read the line to someone who hasn’t seen the film.",
        f"After {around}, name one thing that goes wrong or gets easier for the person in the scene.",
        f"Keep {around} and add one checkable detail. An object, cost or time span would give the shot a target.",
        f"After {around}, leave one precise question for the next shot to answer.",
        f"Say {around} as a question, then as a demonstration. Keep the version that fits the next shot.",
        f"Follow {around} with the result the viewer could see on screen.",
    ]
    if w.social_only:
        fix = f"Follow {w.quote(w.first)} with one action the viewer can see or one problem they’ll recognize."
    elif min(scores) >= 4:
        fix = f"Keep the setup around {around}. Check that the next shot delivers the result or answer it promises."
    else:
        fix = fixes[weak]
    strongest = max((0, 1, 2, 3, 5), key=lambda i: (scores[i], i in (1, 3)))
    reading = " ".join((reasons[4], reasons[strongest]))
    note = "Local wording cues estimate this transcript. Camera work, delivery and reach are outside the grade."
    if len(head) > 96:
        note += " The estimate covers its first 96 words."
    salient = [w.words[i].lower() for i in w.nouns if len(w.words[i]) > 2 and w.words[i].lower() not in AUX]
    row.update(gradingMethod="local-rubric", scoreSource="Automated text-cue estimate",
               scoringVersion=VERSION, scoringLanguage=language, scoreNote=note,
               scores=scores, reasons=reasons, pattern=row.get("pattern") or inferred,
               take=reading, read=reading, fix=fix,
               terms=list(dict.fromkeys([*(row.get("terms") or []), *salient]))[:14])
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="JSON array or a directory of individual JSON records")
    parser.add_argument("--output", type=Path, required=True, help="Destination JSON array")
    parser.add_argument("--scored-only", action="store_true", help="Leave abstentions in intake and write only scored records")
    parser.add_argument("--exclusions", type=Path, help="Optional JSON mapping of film IDs to additional source-review holds")
    args = parser.parse_args()
    if args.input.is_dir():
        rows = [json.loads(p.read_text(encoding="utf-8-sig")) for p in sorted(args.input.glob("*.json"))]
    else:
        rows = json.loads(args.input.read_text(encoding="utf-8-sig"))
    if not isinstance(rows, list):
        raise ValueError("Expected a JSON array.")
    confirmed = {row["id"] for row in rows if row.get("independentAudioConfirmed") or row.get("gradingMethod") == "editorial"}
    holds = audit(rows, confirmed)["exclusions"]
    if args.exclusions:
        holds.update(json.loads(args.exclusions.read_text(encoding="utf8")))
    enriched = [abstain(dict(row), holds[row["id"]]) if row["id"] in holds else enrich_entry(row) for row in rows]
    counts = Counter(row["gradingMethod"] for row in enriched)
    if args.scored_only:
        enriched = [row for row in enriched if row["gradingMethod"] != "unscored"]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=args.output.parent, delete=False) as stream:
        json.dump(enriched, stream, ensure_ascii=False, separators=(",", ":"))
        interim = Path(stream.name)
    interim.replace(args.output)
    print(json.dumps({"input": len(rows), "written": len(enriched), "methods": counts, "version": VERSION}))


if __name__ == "__main__":
    main()
