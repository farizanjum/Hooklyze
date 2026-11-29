import { nearDuplicateOpening } from "./reference-core.mjs";

// Assign once per request, including retries. The policy chooses references only.
export function selectReferences({ hook, product }, {
  choose, archive, contributed,
}) {
  let assignment = null;
  if (hook) {
    try { assignment = choose({ hook, product }); } catch { /* Votes are optional when their store is offline. */ }
  }
  return {
    assignment,
    retrieveEvidence(query) {
      const strategy = assignment?.arm || "subject";
      const limit = Math.min(2, query.limit ?? 2);
      const films = archive({ ...query, strategy, limit });
      if (strategy !== "technique" || limit < 1) return films;
      let examples;
      try {
        examples = contributed({ hook: query.hook, excludeIds: query.excludeIds,
          excludeLines: [...(query.excludeLines || []), ...films.map(film => film.line)], limit: 1 });
      } catch { return films; }
      const example = examples[0];
      if (!example || [...films.map(film => film.line), query.hook, ...(query.excludeLines || [])]
        .some(line => nearDuplicateOpening(line, example.line))) return films;
      return [...films.slice(0, limit - 1), {
        ...example, gradingMethod: "community-preference", matchBasis: "contributor technique",
        pattern: example.pattern || example.technique,
      }];
    },
  };
}
