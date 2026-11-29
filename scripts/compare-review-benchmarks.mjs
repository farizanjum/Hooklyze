// Reads completed runs produced by review-benchmark.mjs. No network access.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const defaultDir = fileURLToPath(new URL("../../", import.meta.url));
const dir = process.argv[2] ? resolve(process.argv[2]) : defaultDir;
const title = "Hooklyze — Review Benchmark";
const kinds = ["baseline", "release", "fresh"];
const jsonName = title + ".json";
const rawPath = (kind) => join("review-benchmarks", kind, jsonName);
const [baseline, release, fresh] = kinds.map((kind) => {
  const run = JSON.parse(readFileSync(join(dir, rawPath(kind)), "utf8"));
  assert(
    run.finishedAt && run.results.length === run.caseCount,
    kind + " is incomplete",
  );
  return run;
});
assert.deepEqual(
  baseline.inputs,
  release.inputs,
  "The regression inputs changed.",
);
assert.equal(
  baseline.archive.indexFingerprint,
  release.archive.indexFingerprint,
);
assert.equal(baseline.version.model, release.version.model);
assert.deepEqual(
  release.version.files,
  fresh.version.files,
  "Fresh cases ran against different code.",
);
for (const run of [baseline, release, fresh]) {
  assert(run.results.every((r) => r.review.mode === run.version.engine));
  assert.equal(new Set(run.results.map((r) => r.id)).size, run.caseCount);
}

const n = (items, test) => items.filter(test).length;
const fmt = (value) => value.toFixed(2);
const cell = (s) =>
  String(s ?? "")
    .replaceAll("|", "\\|")
    .replaceAll("\n", " ");
const link = (kind, md = false) => {
  const relative = rawPath(kind).replaceAll("\\", "/");
  return encodeURI(md ? relative.slice(0, -5) + ".md" : relative);
};
const pairs = (r) =>
  r.results
    .filter((c) => c.variant === "strong")
    .map((strong) => [
      strong,
      r.results.find((c) => c.family === strong.family && c.variant === "weak"),
    ]);
const checks = [
  [
    "Real opens kept byte-for-byte",
    (r) => r.results.filter((c) => c.variant === "strong"),
    (c) => c.review.decision === "keep" && c.metrics.exactInputKeep,
  ],
  [
    "Weakened edits fixed with required details",
    (r) => r.results.filter((c) => c.variant === "weak"),
    (c) => c.metrics.decisionPass,
  ],
  [
    "Original scored higher than its paired weak draft",
    pairs,
    ([a, b]) => a.metrics.meanScore > b.metrics.meanScore,
  ],
  [
    "Control decision matched its predeclared rule",
    (r) => r.results.filter((c) => c.variant === "control"),
    (c) => c.metrics.decisionPass,
  ],
  [
    "Complete scores, six reasons and a decision explanation",
    (r) => r.results,
    (c) =>
      c.metrics.sixScores && c.metrics.sixReasons && c.metrics.decisionReason,
  ],
  [
    "Rewrites containing new six-word matches from displayed references",
    (r) => r.results.filter((c) => !c.metrics.exactInputKeep),
    (c) => c.metrics.referenceCopyFlags.length > 0,
  ],
];
const ratio = (r, select, predicate) => {
  const cohort = select(r);
  return n(cohort, predicate) + "/" + cohort.length;
};
const summary = checks.map(([measure, select, test]) => ({
  measure,
  baseline: ratio(baseline, select, test),
  release: ratio(release, select, test),
}));
const decisions = release.results.map((r) => {
  const previous = baseline.results.find((c) => c.id === r.id);
  return {
    id: r.id,
    hook: r.hook,
    expected: r.expected,
    baselineDecision: previous.review.decision,
    releaseDecision: r.review.decision,
    baselineAverage: previous.metrics.meanScore,
    releaseAverage: r.metrics.meanScore,
    baselinePassed: previous.metrics.decisionPass,
    releasePassed: r.metrics.decisionPass,
    returned: r.review.revision,
  };
});
const report = [
  "# Hooklyze review benchmark",
  "",
  "The revised reviewer fixed " + summary[1].release + " previously tested weak drafts, up from " +
    summary[1].baseline + ". On two fresh weak drafts it fixed " +
    n(fresh.results, (r) => r.expected === "rewrite" && r.metrics.decisionPass) +
    (fresh.results.some((r) => r.expected === "rewrite" && !r.metrics.decisionPass) ?
      ". Generic claims with different phrasing still need attention." : "."), "",
  "The same ten drafts ran through the original and revised reviewer using " +
    release.version.model +
    " on " +
    release.version.engine +
    ". Four additional drafts ran only on the revised reviewer. Each call used the production grading, evidence retrieval, writing and review functions.",
  "",
  "## Ten-case regression",
  "",
  "| Measure | Baseline | Release |",
  "| --- | ---: | ---: |",
  ...summary.map(
    (r) => "| " + r.measure + " | " + r.baseline + " | " + r.release + " |",
  ),
  "",
  "The first run exposed missed edits. The team saw those failures before revising the decision gate. This table measures the resulting regression fixes.",
  "",
  "| Draft | Expected | Baseline | Release | Release mean / 5 |",
  "| --- | --- | --- | --- | ---: |",
  ...decisions.map(
    (r) =>
      "| " +
      r.id +
      " | " +
      r.expected +
      " | " +
      r.baselineDecision +
      " | " +
      r.releaseDecision +
      " | " +
      fmt(r.releaseAverage) +
      " |",
  ),
  "",
  "## What the revised reviewer actually wrote",
  "",
];
for (const r of release.results.filter((r) => r.variant === "weak")) {
  report.push(
    "**" + r.film.company + "**",
    "",
    "> " + cell(r.hook),
    "",
    "Returned " +
      (r.metrics.exactInputKeep
        ? "the draft word for word."
        : "“" + cell(r.review.revision) + "”"),
    "",
    "Reason given by the reviewer — " + cell(r.review.decisionReason),
    "",
  );
}
const edits = release.results.filter((r) => r.review.decision === "rewrite");
const verbatimFacts = edits.filter((r) =>
  [r.product.description, ...r.product.evidence].some((s) => s.includes(r.review.revision)),
);
report.push(
  "Of the " +
    edits.length +
    " release rewrites, " +
    edits.filter((r) => r.review.editKind === "cut").length +
    " came from cutting the draft. " +
    verbatimFacts.length +
    " reproduced a complete sentence from the supplied product brief or evidence word for word. A grounded sentence can meet the decision rule while still reading like product documentation.",
  "",
);
const blunt = release.results.find((r) => r.id === "blunt-control");
report.push(
  "The lowercase marketing regression received **" +
    blunt.review.decision +
    "**. The returned line was “" +
    cell(blunt.review.revision) +
    "”.",
  "",
  "## Four fresh cases",
  "",
  "These four fictional product briefs, expected decisions and required details were frozen after the reviewer changes and before live inference. They have no source launch in the directory.",
  "",
  "| Draft | Expected | Actual | Passed | Returned line |",
  "| --- | --- | --- | --- | --- |",
);
for (const r of fresh.results)
  report.push(
    "| " +
      [
        r.hook,
        r.expected,
        r.review.decision,
        r.metrics.decisionPass ? "Yes" : "No",
        r.metrics.exactInputKeep ? "Exact original" : r.review.revision,
      ]
        .map(cell)
        .join(" | ") +
      " |",
  );
const freshKept = fresh.results.filter((r) => r.expected === "keep");
const freshEdited = fresh.results.filter((r) => r.expected === "rewrite");
report.push(
  "",
  n(freshKept, (r) => r.metrics.decisionPass) +
    "/" +
    freshKept.length +
    " expected keeps were returned verbatim. " +
    n(freshEdited, (r) => r.metrics.decisionPass) +
    "/" +
    freshEdited.length +
    " expected rewrites changed the wording and included the required product details.",
  "",
  "## Evidence and limits",
  "",
  ...fresh.results.filter((r) => !r.metrics.decisionPass).flatMap((r) => [
    "The **" + r.id + "** case missed. Its specificity score was " + r.review.scores[2] +
      "/5. The reviewer explained, “" + cell(r.review.decisionReason) + "” The supplied brief said, “" +
      cell(r.product.description) + "”", ""
  ]),
  "The paired inputs, product briefs, configured model and comparison data were identical across runs. " +
    baseline.archive.total +
    " directory records entered the split. " +
    baseline.archive.excluded.length +
    " matching family records were physically excluded before building the production SQLite search index. Each returned reference ID was checked against the retrieval trace. View counts were withheld. The fresh cases were screened for near-duplicate source openings.",
  "",
  "Scores rate the input hook. A rewrite passes only when the reviewer changes the words, includes the predeclared concepts and removes the flagged filler. The overlap check finds runs of six normalized words present in a displayed comparison and absent from the draft and brief. It cannot establish originality or detect all paraphrases. A filled reason field establishes format, and human reading is still necessary to judge the explanation.",
  "",
  "These small, selected English-language cohorts test editing behavior. Each case received one final model response per run. The study has no viewer outcomes, blinded human panel or repeated sampling to estimate variability. Provider errors were separately checkpointed before a successful response.",
  "",
  "## Raw results",
  "",
  ...kinds.map(
    (kind) =>
      "- [" +
      kind.charAt(0).toUpperCase() +
      kind.slice(1) +
      " JSON](" +
      link(kind) +
      ")",
  ),
  "",
  "The JSON includes the exact input, returned line, six scores, six explanations, retrieved references, model label, source fingerprints and recorded errors.",
  "",
  "## Reproduce",
  "",
  "Run from the app directory with the same provider configured. Use fresh output directories for new measurements.",
  "",
  "~~~powershell",
  "node --import ./scripts/benchmark-provider-pacing.mjs scripts/review-benchmark.mjs --out ../new-review-runs/release",
  "node --import ./scripts/benchmark-provider-pacing.mjs scripts/review-benchmark.mjs --fresh --out ../new-review-runs/fresh",
  "~~~",
  "",
);
const output = {
  measuredRelease: release.finishedAt,
  runs: Object.fromEntries(
    kinds.map((k, i) => [
      k,
      {
        raw: rawPath(k).replaceAll("\\", "/"),
        fingerprint: [baseline, release, fresh][i].fingerprint,
      },
    ]),
  ),
  summary,
  decisions,
  fresh: fresh.results.map((r) => ({
    id: r.id,
    hook: r.hook,
    expected: r.expected,
    decision: r.review.decision,
    returned: r.review.revision,
    passed: r.metrics.pass,
    evidenceCopyFlags: r.metrics.referenceCopyFlags,
  })),
};
writeFileSync(join(dir, title + ".md"), report.join("\n"));
writeFileSync(join(dir, jsonName), JSON.stringify(output, null, 2) + "\n");
