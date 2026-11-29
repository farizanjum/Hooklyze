const stop = new Set(
  "a an and are as at be but by can do for from had has have how i in into is it its of on or our so that the their these this to was we what when who why will with you your".split(
    " ",
  ),
);
function words(value) {
  return (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(
    (word) => !stop.has(word),
  );
}

function patternSignals(text) {
  const hints = [];
  if (text.includes("?")) hints.push("question");
  if (
    /\b(i thought|we thought|i used to|we used to|i was wrong|we lied|i lied|i admit)\b/i.test(
      text,
    )
  )
    hints.push("confession");
  if (
    /\b(tired|cost|bill|expensive|waste|wasted|still|hours|broken|waiting|lose|lost)\b/i.test(
      text,
    )
  )
    hints.push("problem");
  if (/\b(watch|here's|here is|look|show you)\b/i.test(text))
    hints.push("demonstration");
  if (/\d|\b(first|every|never|biggest|fastest|only)\b/i.test(text))
    hints.push("claim");
  return hints;
}

// First-pass lexical retrieval. The reviewer chooses the two closest analogues by meaning.
const indexes = new WeakMap();

function indexFor(library) {
  const cached = indexes.get(library);
  if (cached) return cached;
  const docs = library.filter(entry => typeof entry.line === "string" && entry.line.trim() && entry.gradingMethod !== "unscored" && entry.openingStatus !== "no-transcript" && entry.openingStatus !== "visual-first");
  const postings = new Map();
  for (const [i, entry] of docs.entries()) {
    const tokens = new Set(words([entry.line.slice(0, 700), entry.company, entry.pattern, entry.sector, ...(entry.terms || []).slice(0, 18)].filter(Boolean).join(" ")));
    for (const term of tokens) {
      if (postings.has(term)) postings.get(term).push(i);
      else postings.set(term, [i]);
    }
  }
  const index = { docs, postings };
  indexes.set(library, index);
  return index;
}
export function reviewQuery(hook, product = {}) {
  return [hook, product?.description, ...(product?.evidence || []).slice(0, 3)]
    .filter(Boolean).join(" ").slice(0, 2300);
}

export function retrieve(hook, library) {
  const { docs, postings } = indexFor(library);
  const weights = new Float64Array(docs.length);
  for (const word of new Set(words(hook.slice(0, 2300)))) {
    const matching = postings.get(word);
    if (!matching) continue;
    const specificity = 1 + Math.log((docs.length + 1) / (matching.length + 1));
    for (const i of matching) weights[i] += specificity;
  }
  const hints = patternSignals(hook);
  const ranked = docs.map((entry, index) => {
    const pattern = (entry.pattern || "").toLowerCase();
    return { entry, weight: weights[index] + 2 * hints.filter(hint => pattern.includes(hint)).length };
  }).sort((a, b) => b.weight - a.weight);
  const chosen = ranked
    .filter((item) => item.weight > 0)
    .slice(0, 4)
    .map((item) => item.entry);
  for (const { entry } of ranked) {
    if (chosen.length >= 4) break;
    if (!chosen.some((item) => item.pattern === entry.pattern))
      chosen.push(entry);
  }
  for (const { entry } of ranked) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(entry)) chosen.push(entry);
  }
  return chosen;
}
