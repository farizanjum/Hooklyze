import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Rebuild the comparison from immutable per-stage live checkpoints, without inference.
const base = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL("../../", import.meta.url));
const title = "Hooklyze — Review Benchmark";
const read = (name) => {
  const raw = "review-benchmarks/" + name + "/" + title + ".json";
  const run = JSON.parse(readFileSync(join(base, raw), "utf8"));
  assert(
    run.finishedAt && run.results.length === run.caseCount,
    name + " is unfinished.",
  );
  assert.equal(new Set(run.results.map((r) => r.id)).size, run.caseCount);
  assert(
    run.results.every((r) => r.review.mode === run.version.engine),
    name + " switched model provider.",
  );
  return { ...run, raw };
};
const stages = {
  baseline: read("baseline"),
  firstOriginal: read("release"),
  firstKnown: read("fresh"),
  original: read("final/original"),
  known: read("final/known"),
  blind: read("final/blind"),
};
for (const comparison of [
  [stages.baseline, stages.firstOriginal],
  [stages.firstOriginal, stages.original],
  [stages.firstKnown, stages.known],
]) {
  const [a, b] = comparison;
  assert.deepEqual(a.inputs, b.inputs);
  assert.equal(a.version.fixtures, b.version.fixtures);
  assert.equal(a.archive.indexFingerprint, b.archive.indexFingerprint);
}
for (const run of [stages.blind, stages.known, stages.original]) {
  assert.equal(run.version.model, stages.baseline.version.model);
  assert.deepEqual(run.version.files, stages.original.version.files);
}
const blindSeal =
  "f90fc35917464fcb31e241058f730d81ca3cb6cbdbe57453487066f7b2f74d8c";
assert.equal(stages.blind.version.fixtures, blindSeal);
const ratio = (rows, pred) => rows.filter(pred).length + "/" + rows.length;
const yes = (r) => r.metrics.decisionPass;
const scores = (r) =>
  r.metrics.sixScores && r.metrics.sixReasons && r.metrics.decisionReason;
const copy = (r) => r.metrics.referenceCopyFlags.length > 0;
const keep = (r) => r.expected === "keep";
const weak = (r) => r.expected === "rewrite";
function stats(run) {
  const rows = run.results;
  const changes = rows.filter((r) => !r.metrics.exactInputKeep);
  return {
    passed: ratio(rows, (r) => r.metrics.pass),
    exactKeeps: ratio(
      rows.filter(keep),
      (r) => r.review.decision === "keep" && r.metrics.exactInputKeep,
    ),
    requiredRewrites: ratio(rows.filter(weak), yes),
    completeNotes: ratio(rows, scores),
    copyFlags: ratio(changes, copy),
    changed: changes.length,
    sourced: changes.filter((r) =>
      [r.product.description, ...r.product.evidence].some((s) =>
        s.includes(r.review.revision),
      ),
    ).length,
    misses: rows.filter((r) => !r.metrics.pass).map((r) => r.id),
  };
}
const counts = Object.fromEntries(
  Object.entries(stages).map(([k, r]) => [k, stats(r)]),
);
const cell = (s) =>
  String(s ?? "")
    .replaceAll("|", "\\|")
    .replaceAll("\n", " ");
const percent = (num, den) => num + "/" + den;
const compare = (row, run) => run.results.find((r) => r.id === row.id);
const humanExpectation = (r) =>
  r.expected === "keep-or-faithful-extension"
    ? "Keep or faithful test"
    : r.expected === "keep"
      ? "Keep exact"
      : "Rewrite";
const summaries = [
  ["Original ten", "Baseline", counts.baseline],
  ["Original ten", "First calibration", counts.firstOriginal],
  ["Original ten", "Final", counts.original],
  ["Four former holdouts", "First calibration", counts.firstKnown],
  ["Four former holdouts", "Final", counts.known],
  ["Four untouched cases", "Final", counts.blind],
];
const text = [
  "# Hooklyze review benchmark",
  "",
  "The final reviewer passed **" +
    counts.original.passed +
    "** on the original regression cases, **" +
    counts.known.passed +
    "** on four cases previously used to diagnose missed edits, and **" +
    counts.blind.passed +
    "** on four untouched cases. The blind batch is the only group whose outcomes the implementer had never seen before this release.",
  "",
  "| Cohort | Reviewer | All checks | Exact keeps | Requested rewrites |",
  "| --- | --- | ---: | ---: | ---: |",
  ...summaries.map(
    ([group, stage, c]) =>
      "| " +
      [group, stage, c.passed, c.exactKeeps, c.requiredRewrites].join(" | ") +
      " |",
  ),
  "",
  "The original cohort has five required exact keeps, four required rewrites and one lowercase marketing jab. The jab allows either an exact keep or a grounded extension preserving its stance. It appears in the all-checks column.",
  "",
  "## Previously measured cases",
  "",
  "All versions used the same model, frozen product briefs and physically identical comparison index for their respective cohorts. Changes to the grading prompt, decision gate and handling of grounded product details distinguish the implementations.",
  "",
  "| Case | Expected | Baseline | First calibration | Final | Final words |",
  "| --- | --- | --- | --- | --- | --- |",
];
for (const run of [stages.original, stages.known]) {
  for (const r of run.results) {
    const first =
      run === stages.original ? stages.firstOriginal : stages.firstKnown;
    text.push(
      "| " +
        [
          r.id,
          humanExpectation(r),
          compare(r, stages.baseline)?.review.decision || "—",
          compare(r, first)?.review.decision,
          r.review.decision,
          r.metrics.exactInputKeep ? "Exact original" : r.review.revision,
        ]
          .map(cell)
          .join(" | ") +
        " |",
    );
  }
}
text.push(
  "",
  "The first calibration corrected the four familiar announcement edits but accepted both new generic claims in the credential and print cases. The team saw those two failures before updating the final reviewer. The lowercase draft was returned as “" +
    cell(
      stages.original.results.find((r) => r.id === "blunt-control").review
        .revision,
    ) +
    "”.",
  "",
  "## Blind cases",
  "",
  counts.blind.changed + " blind inputs were rewritten. " + counts.blind.sourced +
    " returned a sentence from the product brief or evidence verbatim. These examples show the reviewer can select a grounded replacement. The test does not assign a creative-writing score.", "",
  "The two keep examples and two rewrite examples below were authored and sealed after the final implementation was frozen. The implementation agent received neither the lines nor their expected decisions. No second samples were taken to improve the outcome.",
  "",
);
for (const r of stages.blind.results) {
  text.push(
    "**" + r.sector + " · " + (r.metrics.pass ? "pass" : "miss") + "**",
    "",
    "> " + cell(r.hook),
    "",
    "Expected **" +
      humanExpectation(r) +
      "**. Received **" +
      r.review.decision +
      "**. " +
      (r.metrics.exactInputKeep
        ? "The returned line matched the input byte for byte."
        : "Returned “" + cell(r.review.revision) + "”"),
    "",
    "The reviewer said, “" +
      cell(r.review.decisionReason) +
      "” The brief supplied the following fact. “" +
      cell(r.product.description) +
      "”",
    "",
  );
}
text.push(
  "## Scores, evidence and copying",
  "",
  "| Final cohort | Six scores, six reasons and decision reason | Changed lines with a new six-word reference match | Changes copied verbatim from the supplied product material |",
  "| --- | ---: | ---: | ---: |",
);
for (const [label, key] of [
  ["Original ten", "original"],
  ["Former holdouts", "known"],
  ["Blind cases", "blind"],
]) {
  const c = counts[key];
  text.push(
    "| " +
      [
        label,
        c.completeNotes,
        c.changed ? c.copyFlags : "No changed lines",
        c.changed ? percent(c.sourced, c.changed) : "No changed lines",
      ].join(" | ") +
      " |",
  );
}
const strong = stages.original.results.filter((r) => r.variant === "strong");
const separation = ratio(
  strong,
  (r) =>
    r.metrics.meanScore >
    stages.original.results.find(
      (w) => w.family === r.family && w.variant === "weak",
    ).metrics.meanScore,
);
text.push(
  "",
  "On the original matched pairs, " +
    separation +
    " originals scored higher than their weaker edit. Scores apply to the submitted draft. Required rewrites must change the wording, preserve the specified concepts and remove the planted announcement filler. The six-word comparison check ignores phrases already present in the author’s material. Paraphrases can go undetected.",
  "",
  stages.original.archive.total +
    " source records entered the original split. Both Airtable/Hyperagent cuts and the three other matched company records were held out, leaving " +
    stages.original.archive.indexed +
    " examples in the SQLite index. Both synthetic cohorts were screened for near-duplicate openings. Every returned comparison ID was checked against the permitted records and retrieval trace. The grader never received directory scores or view counts.",
  "",
  "Each case used one completed response from " +
    stages.original.version.model +
    " via " +
    stages.original.version.engine +
    ". The evaluator called the production server modules using fixed product briefs. The UI and live website extraction were outside this benchmark. The small, deliberately selected English examples cannot establish broad accuracy, prose quality or audience retention. Exact reuse of a product fact can be accurate while still sounding like documentation.",
  "",
  "## Reproduce and inspect",
  "",
  "All raw responses include the six sub-scores, individual rationales, source facts, matched IDs, final revision, provider and code fingerprints.",
  "",
  ...Object.entries(stages).map(
    ([name, r]) =>
      "- [" +
      {
        baseline: "Original baseline",
        firstOriginal: "First calibration on original ten",
        firstKnown: "First calibration on the four former holdouts",
        original: "Final original ten",
        known: "Final former holdouts",
        blind: "Final blind cases",
      }[name] +
      "](" +
      encodeURI(r.raw) +
      ")",
  ),
  "",
  "The blind fixture’s SHA-256 is `" + blindSeal + "`.",
  "",
  "Run from the app directory with Node 22.18 or later and the configured provider. Use new folders for additional measurements.",
  "",
  "~~~powershell",
  "node --import ./scripts/benchmark-provider-pacing.mjs scripts/review-benchmark.mjs --blind --out ../new-final/blind",
  "node --import ./scripts/benchmark-provider-pacing.mjs scripts/review-benchmark.mjs --fresh --out ../new-final/known",
  "node --import ./scripts/benchmark-provider-pacing.mjs scripts/review-benchmark.mjs --out ../new-final/original",
  "~~~",
  "",
);
const output = {
  provider: stages.original.version.engine,
  model: stages.original.version.model,
  blindFixtureSha256: blindSeal,
  measures: counts,
  runs: Object.fromEntries(
    Object.entries(stages).map(([key, r]) => [
      key,
      {
        raw: r.raw,
        fingerprint: r.fingerprint,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        cases: r.caseCount,
        recordedErrors: r.errors.length,
      },
    ]),
  ),
  finalCases: Object.fromEntries(
    ["original", "known", "blind"].map((k) => [
      k,
      stages[k].results.map((r) => ({
        id: r.id,
        hook: r.hook,
        expected: r.expected,
        decision: r.review.decision,
        decisionReason: r.review.decisionReason,
        revision: r.review.revision,
        metrics: r.metrics,
      })),
    ]),
  ),
};
writeFileSync(join(base, title + ".md"), text.join("\n"));
writeFileSync(
  join(base, title + ".json"),
  JSON.stringify(output, null, 2) + "\n",
);
