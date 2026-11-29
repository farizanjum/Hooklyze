import taxonomy from "../data/techniques.json" with { type: "json" };

const stop = new Set(("a an the and or nor but as at be by can did do does for from had has have how i if in into is it its " +
  "me my of on our out so that their them there these they this to was we what when where who why will with you your " +
  "are were all any now one just new make makes making get got going really today here there very us use using used " +
  "about also lets like would could should than then through more most first every ai product platform tool company " +
  "recently started starting hi hey hello build built building find found interesting thing things not").split(/\s+/));
const problemAxis = new Map([
  ["unclear reference", 0], ["vague claim", 2], ["empty announcement", 2], ["missing action", 2],
  ["buried opening", 4], ["repetition", 4], ["unearned promise", 5],
]);
const problemForms = new Map([
  ["unclear reference", ["Demonstration", "Problem-first"]], ["vague claim", ["Demonstration", "Number-first"]],
  ["empty announcement", ["Demonstration", "Problem-first"]], ["missing action", ["Demonstration"]],
  ["buried opening", ["Number-first", "Question", "Confession"]], ["repetition", ["Contrast", "Confession"]],
  ["unearned promise", ["Demonstration", "Problem-first"]],
]);

function tokens(text) {
  return String(text || "").toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "")
    .replace(/[’']/g, "").match(/[\p{L}\p{N}]+/gu) || [];
}

function queryTerms(text) {
  const useful = tokens(text).filter(t => t.length > 1 && t.length <= 40 && !stop.has(t));
  return [...new Set(useful)].slice(0, 36).map(t => '"' + t + '"').join(" OR ");
}

function overlap(short, long) {
  const other = new Set(long);
  const unique = new Set(short);
  let matches = 0;
  for (const token of unique) if (other.has(token)) matches++;
  return matches / unique.size;
}

// Compare the source words before any stopword removal. A short excerpt, minor word substitution,
// or a changed first sentence in a longer quote can otherwise leak a held-out film into its own review.
export function nearDuplicateOpening(left, right) {
  const a = tokens(left).slice(0, 180), b = tokens(right).slice(0, 180);
  if (!a.length || !b.length) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const phrase = short.join(" "), passage = long.join(" ");
  if (phrase === passage) return true;
  if (short.length >= 3 && (" " + passage + " ").includes(" " + phrase + " ")) return true;
  // A spelling mistake in a short hook can remove two adjacent word pairs.
  if (phrase.length >= 12 && Math.abs(passage.length - phrase.length) <= 8) {
    const trigrams = text => Array.from({ length: text.length - 2 }, (_, i) => text.slice(i, i + 3));
    const leftGrams = trigrams(phrase), rightGrams = trigrams(passage);
    if (overlap(leftGrams, rightGrams) >= 0.78 && overlap(rightGrams, leftGrams) >= 0.78) return true;
  }
  if (short.length < 4) return false;
  const grams = words => words.slice(1).map((word, i) => words[i] + " " + word);
  const content = overlap(short, long);
  return content >= 0.72 && overlap(grams(short), grams(long)) >= 0.48;
}

function openingForms(hook) {
  const forms = new Set();
  if (/\?/.test(hook)) forms.add("Question");
  if (/\b(?:thought|lied|admit|used to|was wrong)\b/i.test(hook)) forms.add("Confession");
  if (/\b(?:watch|look at|let me show|let’s see|here’s how)\b/i.test(hook)) forms.add("Demonstration");
  if (/^\s*(?:\$?\d|one (?:in|out of)|half of)/i.test(hook)) forms.add("Number-first");
  if (/\b(?:tired|waste[ds]?|broken|stuck|waiting for|hate[sd]?|losing)\b/i.test(hook)) forms.add("Problem-first");
  return forms;
}

function productText(product, facts) {
  const items = typeof product === "string" ? [product] : [
    product?.name, product?.title, product?.description, ...(Array.isArray(product?.evidence) ? product.evidence.slice(0, 5) : []),
  ];
  return [...items, ...(Array.isArray(facts) ? facts.slice(0, 5) : [])]
    .filter(value => typeof value === "string").join(" ").slice(0, 3000);
}

export function createArchiveReader(db) {
  const manifest = db.prepare("SELECT version, sha256, film_count FROM manifest").get();
  if (manifest?.version !== 4 || !manifest.film_count) {
    db.close();
    throw Error("Refresh the archive with node scripts/refresh-references.mjs.");
  }
  const search = db.prepare(`SELECT films.*, -bm25(search, 3, 4, 1, 1.5, 2) AS relevance FROM search
    JOIN films ON films.rowid = search.rowid WHERE search MATCH ? ORDER BY relevance DESC, films.id LIMIT 160`);
  const editorial = db.prepare("SELECT * FROM films WHERE gradingMethod = 'editorial' AND pattern = ? ORDER BY id");
  const annotated = db.prepare(`SELECT * FROM films WHERE gradingMethod IN ('editorial','transcript-review')
    AND json_extract(annotation,'$.recommendedExample') = 1 ORDER BY id`);
  const heldOut = db.prepare("SELECT line FROM films WHERE id = ?");
  const metadata = () => db.prepare("SELECT version, sha256, film_count FROM manifest").get();

  function retrieve({ hook = "", product = "", facts = [], diagnosis = null, limit = 3, excludeIds = [], excludeLines = [], strategy = "subject", techniqueIds = [] } = {}) {
    const max = Number.isInteger(limit) ? Math.max(0, Math.min(8, limit)) : 3;
    if (!max) return [];
    const blockedIds = new Set(excludeIds);
    const blockedLines = [hook, ...excludeLines].filter(s => typeof s === "string" && s.trim());
    for (const id of blockedIds) {
      const line = heldOut.get(id)?.line;
      if (line) blockedLines.push(line);
    }
    const problem = diagnosis?.problem;
    const axis = problemAxis.get(problem) ?? 4;
    const forms = openingForms(hook);
    const targetForms = new Set(problemForms.get(problem) || []);
    const ranked = [];
    if (strategy === "technique") {
      // This treatment never scores product vocabulary. It uses only curated techniques,
      // an identified issue and the shape of the submitted opening.
      if (/\b(?:like a|the equivalent of|think of .* as)\b/i.test(hook)) forms.add("Analogy");
      if (/\b(?:instead of|rather than|but (?:now|then)|not (?:a|the|your))\b/i.test(hook)) forms.add("Contrast");
      if (/\b(?:first|only|best|better|fastest|better than)\b/i.test(hook)) forms.add("Bold claim");
      const requested = new Set(techniqueIds);
      for (const row of annotated.all()) {
        const note = JSON.parse(row.annotation);
        if (!note.recommendedExample || blockedIds.has(row.id)) continue;
        let affinity = 0, matchBasis;
        for (const [index, id] of note.techniqueIds.entries()) {
          const t = taxonomy[id];
          const explicit = requested.has(id);
          const diagnosed = t.problems.includes(problem);
          const form = t.forms.some(f => forms.has(f));
          const value = (explicit ? 8 : 0) + (diagnosed ? 3 : 0) + (form ? 1 : 0);
          const weighted = value * (index === 0 ? 1 : 0.8);
          if (weighted > affinity) {
            affinity = weighted;
            matchBasis = explicit ? "named technique" : diagnosed ? "diagnosed technique" : "opening form";
          }
        }
        if (!affinity) continue;
        const scores = JSON.parse(row.scores);
        const sourcePreference = row.gradingMethod === "editorial" ? 0.03 : 0;
        ranked.push({ row, scores, matchBasis, weight: affinity + scores[axis] * 0.04 + sourcePreference });
      }
    } else {
      const candidates = new Map();
      function consider(row) {
        if (!candidates.has(row.id)) candidates.set(row.id, { row, lexical: 0 });
        return candidates.get(row.id);
      }
      for (const [text, scale] of [[hook, 1], [productText(product, facts), hook ? 0.8 : 1]]) {
        const expression = queryTerms(text);
        if (!expression) continue;
        const matches = search.all(expression);
        const best = matches[0]?.relevance || 1;
        for (const row of matches) {
          // A term occurring across nearly the whole collection should not become a strong subject
          // match simply because all matches were weak. FTS5 scores common terms close to zero.
          const relevance = scale * row.relevance / Math.max(best, 2.5);
          consider(row).lexical += relevance;
        }
      }
      for (const pattern of new Set([...forms, ...targetForms])) {
        for (const row of editorial.all(pattern)) consider(row);
      }
      for (const { row, lexical } of candidates.values()) {
        if (blockedIds.has(row.id)) continue;
        // A transcript review can identify a poor fit or a fragment. Keep it in the
        // browsable archive, but don't offer it to the writer as a positive example.
        if (row.gradingMethod === "transcript-review" && !JSON.parse(row.annotation)?.recommendedExample) continue;
        const scores = JSON.parse(row.scores);
        const isEditorial = row.gradingMethod === "editorial";
        const form = forms.has(row.pattern);
        const diagnosed = targetForms.has(row.pattern) && scores[axis] >= 4;
        if (lexical < 0.09 && !form && !diagnosed) continue;
        const matchBasis = lexical >= 0.09 ? "subject wording" : form ? "opening form" : "diagnosed technique";
        const relevance = lexical + (form ? 0.16 : 0) + (diagnosed ? 0.14 : 0);
        // Provenance and evidence on the relevant axis only break close relevance calls.
        // No view count, outcome, or negative training label participates in selection.
        const provenanceWeight = isEditorial ? 1.22 : row.gradingMethod === "transcript-review" ? 1.08 : 1;
        const weight = relevance * provenanceWeight * (0.96 + scores[axis] * 0.02);
        ranked.push({ row, weight, scores, matchBasis });
      }
    }
    ranked.sort((a, b) => b.weight - a.weight || a.row.id.localeCompare(b.row.id, "en"));
    const chosen = [];
    const companies = new Set();
    for (const { row, scores, matchBasis } of ranked) {
      if (companies.has(row.company.toLowerCase()) || blockedLines.some(line => nearDuplicateOpening(line, row.line))) continue;
      const { relevance, annotation, ...reference } = row;
      const note = annotation ? JSON.parse(annotation) : null;
      const reasons = JSON.parse(row.reasons);
      chosen.push({ ...reference, scores, reasons, matchBasis,
        technique: note?.move || (problemAxis.has(problem) ? reasons[axis] : row.technique),
        techniqueLabels: note?.techniqueIds.map(id => taxonomy[id].label) || [],
        techniqueCaveat: note?.caveat || null, techniqueCue: note?.cue || null,
        recommendedExample: note?.recommendedExample ?? null,
      });
      companies.add(row.company.toLowerCase());
      blockedLines.push(row.line);
      if (chosen.length === max) break;
    }
    return chosen;
  }
  return { retrieve, metadata, close: () => db.close() };
}
