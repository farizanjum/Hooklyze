// These cheap checks catch obvious topic and polarity changes before an independent model audit.
// A conservative rejection still gives the writer their own, speakable line.
const filler = new Set("a an the at for of on in to by as with about from and or my your our their his her its us them this that these those it is are was were be been has have had do did does can could would will should i you he she we they me i'm we're it's here's just really basically very today now so how what why when where who new launch launching introduce introducing excited thrilled announce announcing proud finally future better changing change everything game gamechanging next generation world work forever something amazing big powerful incredible revolutionary innovative innovation groundbreaking seamless solution solutions platform product technology".split(" "));
const roots = text => new Set((text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) || []).filter(w => !filler.has(w)).map(w => w.length > 4 ? w.replace(/ies$/, "y").replace(/s$/, "") : w));
const negative = /\b(?:bad|dumb|stupid|terrible|awful|lousy|useless|rubbish|broken|sucks?|fails?|failing|struggl\w*|terribly|horrib\w*|hates?|can't|cannot|couldn't|doesn't|don't|isn't|aren't|wasn't|won't|not|never|no good|no idea|poor(?:ly)?)\b/i;
const stripIntro = text => text.replace(/^(?:(?:we(?:'re|’re| are)|i(?:'m|’m| am)) (?:excited|pleased|happy|thrilled) to (?:announce|say|share)(?: that)?|(?:here(?:'s|’s| is) the thing|basically|to be honest)[,:])\s+/i, "").trim();
const tidy = text => text.replace(/^\p{Ll}/u, c => c.toUpperCase()).replace(/\b(?:ai|api|seo|css|html)\b/gi, t => t.toUpperCase());

export function hasDraftFocus(hook) {
  return roots(stripIntro(hook)).size > 0;
}

export function sameDraftWords(left, right) {
  const words = value => value.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu)?.join(" ") || "";
  return words(left) === words(right);
}

export function keepsDraftFocus(hook, revision) {
  const anchors = roots(stripIntro(hook));
  if (!anchors.size) return true;
  const words = roots(revision);
  const retained = [...anchors].filter(word => words.has(word)).length;
  if (retained < Math.min(2, Math.ceil(anchors.size / 3))) return false;
  const original = hook.replace(/’/g, "'");
  const edited = revision.replace(/’/g, "'");
  if (negative.test(original) && !negative.test(edited)) return false;
  const limits = original.match(/\b(?:first|last|only|never|second|third|fourth|fifth)\b/gi) || [];
  if (limits.some(term => !new RegExp("\\b" + term + "\\b", "i").test(edited))) return false;
  return true;
}

export function keepDraft(hook) {
  return { line: hook, support: [], exact: true, keptDraft: true };
}

export function needsDemonstration(hook) {
  return hook.length <= 145 && /\b(?:bad|dumb|terrible|broken|useless|awful|horrible|sucks?|lousy|clueless|hopeless|rubbish|struggles?)\b/i.test(hook)
    && !/\d|\b(?:after|yesterday|last week|first time|because|when it|for example)\b/i.test(hook);
}

export function rankEvidence(hook, evidence) {
  if (!hook) return evidence;
  const focus = roots(hook);
  const score = value => {
    const overlap = [...roots(value)].filter(word => focus.has(word)).length;
    const task = /\b(?:draft|write|rewrite|edit|review|debug|fix|file|trace|compare|match|plan|design|reconcile|categorize|tag|sort|record|generate|analyze|translate|summarize|schedule|send|track|diagnose|identify|test|extract|prepare|classify|export)\s+\S+/i.test(value);
    const benchmark = /\b(?:benchmarks?|latency|tokens?\s*\/\s*s|GHz|MHz|milliseconds?|throughput|CPU|GPU)\b/i.test(value);
    return overlap * 4 + Number(task) * 3 - Number(benchmark && !overlap) * 6;
  };
  return [...evidence].sort((left, right) => score(right) - score(left));
}

export function audienceTest(hook, task) {
  if (typeof task !== "string") return null;
  let line = task.trim().replace(/^["“]|["”]$/g, "");
  const echoed = line.match(/^(.+?[.!?])\s+(.+)$/u);
  if (echoed && sameDraftWords(hook, echoed[1])) line = echoed[2];
  // A proposed test may introduce an example input or artifact. It may never report an invented result.
  if (line.length < 14 || line.length > 155 || /[\[\]{}\n]/.test(line) || !/^[^.!?]+[.!?]?$/.test(line)) return null;
  if (/[a-z]/i.test(hook) && !/^(?:ask|give|try|hand|show|put|feed|take|tell|pick|open|type|send|use|paste|drop|pull|load|compare|check|write|draft|read|run|find|test|look|watch|can|could|would|what|which|how|let['’]s)\b/i.test(line)) return null;
  if (/^(?:how|why) (?:can|could|should|would|do) (?:you|we)\b/i.test(line)) return null;
  if (/\b(?:guarantee|always|instantly|immediately|automatically|will fail|can['’]t even|watch (?:it|them) fail|see (?:it|them) fail|see how (?:bad|awful)|see why|fixes everything)\b/i.test(line)) return null;
  const prior = roots(hook);
  const novel = [...roots(line)].filter(word => !prior.has(word));
  if (novel.length < 2 || /\b(?:an? (?:[a-z]+ ){0,2}task|in action|what (?:it|they) can do|give it a try|try it out|do better)\b/i.test(line)) return null;
  const first = tidy(hook.trim());
  return (/[.!?…]$/.test(first) ? first : first + ".") + " " + tidy(/[.!?]$/.test(line) ? line : line + ".");
}
