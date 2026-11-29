/**
 * Run from the app with Node 22.18+. --check builds the independent evidence database
 * and validates the fixtures without a provider call. --report regenerates the Markdown
 * from this run's JSON. --out DIR chooses a different output/checkpoint directory.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
  refreshReferences,
  readReferenceSources,
} from "./refresh-references.mjs";
import {
  openArchiveEvidence,
  nearDuplicateOpening,
} from "../server/reference-store.mjs";
import { generateReview } from "../server/reviewer.mjs";
import { status, provider } from "../server/model.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const flags = process.argv.slice(2);
const blind = flags.includes("--blind");
const supplemental = blind || flags.includes("--fresh");
const casesFile = blind ? "review-benchmark-blind.json" : supplemental ? "review-benchmark-fresh.json" : "review-benchmark-cases.json";
const casesPath = join(root, "scripts", casesFile);
const out = flags.includes("--out")
  ? resolve(flags[flags.indexOf("--out") + 1])
  : resolve(root, "..");
const jsonPath = join(out, "Hooklyze — Review Benchmark.json");
const mdPath = join(out, "Hooklyze — Review Benchmark.md");
const fixtureGroups = JSON.parse(
  readFileSync(casesPath, "utf8").replace(/^\uFEFF/, ""),
);
const axes = [
  "Clarity",
  "Stakes",
  "Specificity",
  "Curiosity",
  "Pattern",
  "Payoff",
];
const hash = (data) => createHash("sha256").update(data).digest("hex");
const stamp = () => new Date().toISOString();
const fold = (text) =>
  String(text || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const words = (text) =>
  String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .match(/[\p{L}\p{N}]+/gu) || [];
const norm = (text) => words(text).join(" ");
const mean = (values) => values.reduce((sum, n) => sum + n, 0) / values.length;

function moduleHashes(path, result = {}) {
  const name = relative(root, path).replaceAll("\\", "/");
  if (result[name]) return result;
  const script = readFileSync(path, "utf8");
  result[name] = hash(script);
  for (const [, spec] of script.matchAll(/from\s+["'](\.[^"']+\.mjs)["']/g))
    moduleHashes(resolve(dirname(path), spec), result);
  return result;
}

function prepare() {
  const source = readReferenceSources();
  const byId = new Map(source.films.map((f) => [f.id, f]));
  const cases = [];
  for (const group of fixtureGroups) {
    const film = byId.get(group.filmId);
    if (!group.control) {
      assert(
        film?.line.includes(group.strong),
        "The strong case must be a verbatim source excerpt: " + group.id,
      );
      assert(group.weak && group.weak !== group.strong);
    }
    for (const variant of group.control ? ["strong"] : ["strong", "weak"]) {
      cases.push({
        id: group.control ? group.id : group.id + "-" + variant,
        family: group.id,
        variant: group.control ? "control" : variant,
        hook: group[variant],
        sector: group.sector,
        expected: variant === "weak" ? "rewrite" : group.expect || "keep",
        why: variant === "weak" ? group.whyWeak : group.whyStrong,
        product: { description: group.brief, evidence: group.evidence },
        checks: group.checks,
        film: film
          ? {
              id: film.id,
              company: film.company,
              source: film.source,
              views: film.views,
              snapshot: film.snapshot,
              archiveScores: film.scores,
              gradingMethod: film.gradingMethod,
            }
          : null,
      });
    }
  }
  const aliases = fixtureGroups.flatMap((g) => g.aliases || []);
  const families = source.films.filter((film) =>
    [film.id, film.company, film.launch, film.productUrl].some((field) =>
      aliases.some((alias) => fold(field).includes(fold(alias))),
    ),
  );
  const blockedSources = new Set(families.map((f) => f.source).filter(Boolean));
  const blockedMedia = new Set(
    families.map((f) => f.sourceMediaId).filter(Boolean),
  );
  const blockedLines = [
    ...new Set([...families.map((f) => f.line), ...cases.map((c) => c.hook)]),
  ];
  const excluded = source.films.filter(
    (film) =>
      blockedSources.has(film.source) ||
      blockedMedia.has(film.sourceMediaId) ||
      blockedLines.some((line) => nearDuplicateOpening(line, film.line)),
  );
  const excludeIds = new Set(excluded.map((f) => f.id));
  const films = source.films.filter((f) => !excludeIds.has(f.id));
  for (const f of families) assert(excludeIds.has(f.id));
  for (const c of cases) if (c.film) assert(excludeIds.has(c.film.id));
  const dir = mkdtempSync(join(tmpdir(), "hooklyze-bench-"));
  const database = join(dir, "references.sqlite");
  let store;
  try {
    for (const [name, editorial] of [
      ["hooks.json", true],
      ["catalog.json", false],
    ]) {
      writeFileSync(
        join(dir, name),
        JSON.stringify(
          films.filter((f) => (f.gradingMethod === "editorial") === editorial),
        ),
      );
    }
    refreshReferences(dir, database);
    store = openArchiveEvidence(database);
    assert.equal(store.metadata().film_count, films.length);
    const byAllowedId = new Map(films.map((f) => [f.id, f]));
    return {
      cases,
      source,
      films,
      excluded: excluded.map(({ id, company, source }) => ({
        id,
        company,
        source,
      })),
      store,
      byAllowedId,
      close,
    };
  } catch (e) {
    close();
    throw e;
  }
  function close() {
    store?.close();
    for (const name of [
      "references.sqlite",
      "references.sqlite-journal",
      "references.sqlite-shm",
      "references.sqlite-wal",
      "hooks.json",
      "catalog.json",
    ]) {
      const path = join(dir, name);
      if (existsSync(path)) unlinkSync(path);
    }
    rmdirSync(dir);
  }
}

// Detect new exact spans of six or more tokens in the returned comparisons.
// A span already present in the author's material is an allowed reuse.
function copying(revision, authored, references) {
  const grams = (text) => {
    const list = words(text);
    return list.slice(5).map((_, i) => list.slice(i, i + 6).join(" "));
  };
  const allowed = new Set(authored.flatMap(grams));
  const output = new Set(grams(revision).filter((g) => !allowed.has(g)));
  return references.flatMap((film) => {
    const spans = [...new Set(grams(film.line).filter((g) => output.has(g)))];
    return spans.length ? [{ id: film.id, spans }] : [];
  });
}

function metrics(c, review, references) {
  const reasons = review.reasons,
    scores = review.scores;
  const six =
    Array.isArray(scores) &&
    scores.length === 6 &&
    scores.every((v) => Number.isInteger(v) && v >= 1 && v <= 5);
  const rationales =
    Array.isArray(reasons) &&
    reasons.length === 6 &&
    reasons.every((s) => typeof s === "string" && s.trim().length >= 12);
  const exact = review.revision === c.hook,
    changed = norm(review.revision) !== norm(c.hook);
  const text = norm(review.revision);
  const keyDetails = c.checks.every((group) =>
    group.some((term) => text.includes(norm(term))),
  );
  const fillerGone =
    !/\b(?:excited to announce|thrilled to announce|proud to be revolutionizing|changing the game)\b/i.test(
      review.revision,
    );
  const preservesBluntTest =
    keyDetails &&
    /\b(?:try|ask|give|test|write|draft|show|read|send)\b/i.test(
      review.revision,
    ) &&
    /\b(?:email|subject|post|copy|campaign|brief|launch)\b/i.test(
      review.revision,
    );
  const decisionPass =
    c.expected === "keep"
      ? review.decision === "keep" && exact
      : c.expected === "rewrite"
        ? review.decision === "rewrite" && changed && keyDetails && fillerGone
        : (review.decision === "keep" && exact) ||
          (review.decision === "rewrite" && changed && preservesBluntTest);
  const copied = copying(
    review.revision,
    [c.hook, c.product.description, ...c.product.evidence],
    references,
  );
  const completeReason =
    typeof review.decisionReason === "string" &&
    review.decisionReason.trim().length >= 12;
  return {
    sixScores: six,
    sixReasons: rationales,
    decisionReason: completeReason,
    exactInputKeep: exact,
    substantiveTextChange: changed,
    keyDetailCheck: keyDetails,
    boilerplateRemoved: fillerGone,
    decisionPass,
    referenceCopyFlags: copied,
    meanScore: six ? mean(scores) : null,
    pass: decisionPass && six && rationales && completeReason && !copied.length,
  };
}

function checkpoint(run) {
  const temp = jsonPath + ".tmp";
  writeFileSync(temp, JSON.stringify(run, null, 2) + "\n");
  renameSync(temp, jsonPath);
}

function markdown(run) {
  const rows = run.results.filter((r) => r.review);
  const modes = [...new Set(rows.map((r) => r.review.mode))].join(", ");
  const checked = (predicate) => rows.filter(predicate).length;
  const portions = (kind) => {
    const r = rows.filter((x) => x.variant === kind);
    return r.filter((x) => x.metrics.decisionPass).length + "/" + r.length;
  };
  const esc = (text) =>
    String(text ?? "")
      .replaceAll("|", "\\|")
      .replaceAll("\n", " ");
  const avg = (r) => r?.metrics.meanScore?.toFixed(2) ?? "—";
  const pairs = rows
    .filter((r) => r.variant === "strong")
    .map((strong) => ({
      strong,
      weak: rows.find(
        (r) => r.family === strong.family && r.variant === "weak",
      ),
    }))
    .filter((p) => p.weak);
  const md = [
    "# Hooklyze review benchmark",
    "",
    "Measured " +
      run.startedAt.slice(0, 10) +
      " UTC. " +
      rows.length +
      " of " +
      run.caseCount +
      " real inference runs completed. The same fixed product brief was supplied for both members of each pair.",
    "",
    "**Model** — " + run.version.model + " via " + (modes || "pending") + ".",
    "",
    "## Results",
    "",
    "| Measure | Observed |",
    "| --- | --- |",
    "| Originals with a higher mean score than their paired weaker edit | " +
      pairs.filter(
        ({ strong, weak }) => strong.metrics.meanScore > weak.metrics.meanScore,
      ).length +
      "/" +
      pairs.length +
      " |",
    "| Real openings returned byte-for-byte with a keep decision | " +
      portions("strong") +
      " |",
    "| Weakened openings rewritten with the specified details and the flagged filler removed | " +
      portions("weak") +
      " |",
    "| Controls meeting their predeclared decision rule | " +
      portions("control") +
      " |",
    "| Results with six integer scores and six rationale strings of at least 12 characters | " +
      checked((r) => r.metrics.sixScores && r.metrics.sixReasons) +
      "/" +
      rows.length +
      " |",
    "| Results containing a new six-word span from a displayed comparison | " +
      checked((r) => r.metrics.referenceCopyFlags.length) +
      "/" +
      rows.length +
      " |",
    "| Outputs with a written decision reason | " +
      checked((r) => r.metrics.decisionReason) +
      "/" +
      rows.length +
      " |",
    "| Results with at least one displayed comparison | " +
      checked((r) => r.comparisons.length > 0) +
      "/" +
      rows.length +
      " |",
    "",
    "## Matched pairs",
    "",
    "Strong and weak labels were fixed before inference. The average is over the six text scores, each on a 1–5 scale. A small change in average can accompany a useful editorial decision.",
    "",
    "| Family | Original expected keep | Weakened expected rewrite | Original mean | Weakened mean |",
    "| --- | --- | --- | ---: | ---: |",
  ];
  for (const family of fixtureGroups.filter((g) => !g.control)) {
    const a = rows.find((r) => r.id === family.id + "-strong"),
      b = rows.find((r) => r.id === family.id + "-weak");
    md.push(
      "| " +
        esc(a?.film?.company || family.id) +
        " | " +
        (a?.review.decision || "unavailable") +
        " | " +
        (b?.review.decision || "unavailable") +
        " | " +
        avg(a) +
        " | " +
        avg(b) +
        " |",
    );
  }
  md.push("", "## Decisions worth reading", "");
  for (const r of rows) {
    md.push(
      "### " + esc(r.film?.company || r.family) + " · " + r.variant,
      "",
      "**Draft** — " + esc(r.hook),
      "",
      "**Result** — " +
        (r.metrics.decisionPass ? "Pass" : "Miss") +
        ". " +
        r.review.decision +
        ". " +
        esc(r.review.decisionReason),
      "",
    );
    if (!r.metrics.exactInputKeep)
      md.push("**Returned line** — " + esc(r.review.revision), "");
    md.push(
      "**Scores** — " +
        axes.map((axis, i) => axis + " " + r.review.scores[i]).join(" · ") +
        ".",
      "",
    );
    if (r.film) md.push("[Watch the source launch](" + r.film.source + ")", "");
  }
  md.push(
    "## What this measures",
    "",
    supplemental ? "These synthetic cases were written after the reviewer changes were complete. Their product briefs, expected decisions and required details were fixed before review. Each is a separate product scenario." : "Four directory launches supplied the original words. Each full opening had an earlier editorial average of at least 4/5. AquaShield had 5/5. These prior scores helped select the cases and were withheld from the reviewer. The paired drafts are deliberately weakened edits. The short lowercase OpenDirectory example is a known regression. The freezer line and its product brief are fictional. The archived examples use fixed paraphrased product briefs. View counts played no role in the expected decisions.",
    "",
    "The runner rebuilds the production SQLite FTS index after removing every matching publisher, launch alias, known media ID, source URL and near-duplicate opening for this holdout. It also removes overlaps with the control inputs. The benchmark invokes the server’s review function with that isolated index. The network layer for fetching a product website and the HTTP request limiter are outside this test.",
    "",
    run.archive.total +
      " records entered the split. " +
      run.archive.excluded.length +
      " were held out and " +
      run.archive.indexed +
      " were available as comparisons. Every comparison ID returned was checked against that pool.",
    "",
    "Copy flags require six consecutive normalized tokens from a displayed reference that were absent from the draft and brief. Paraphrases and model pretraining can escape this check. Key-detail checks verify the presence of named concepts. Every case tests a particular editorial decision. These results do not estimate virality, public accuracy or human inter-rater agreement.",
    "",
    "## Reproduce",
    "",
    "Run from the app directory with a configured inference provider and Node 22.18 or later.",
    "",
    "~~~powershell",
    "node scripts/review-benchmark.mjs --check",
    "node scripts/review-benchmark.mjs --out ./benchmark-run",
    "~~~",
    "",
    "The JSON stores the original inputs, expected rules, decisions, complete six-part rationales, references, elapsed times, provider labels, source fingerprints and failures. The runner reuses a completed case only when its fingerprint matches the current code, fixtures, corpus and configured model. Live inference may vary across runs.",
    "",
  );
  if (run.errors.length)
    md.push(
      "**Run errors** — " +
        run.errors.map((e) => e.id + " " + e.message).join(" · "),
      "",
    );
  return md.join("\n");
}
function writeReport(run) {
  mkdirSync(out, { recursive: true });
  writeFileSync(mdPath, markdown(run));
}

async function main() {
  if (flags.includes("--report")) {
    writeReport(JSON.parse(readFileSync(jsonPath, "utf8")));
    return;
  }
  const split = prepare();
  try {
    const engine = provider();
    const code = moduleHashes(join(root, "server/reviewer.mjs"));
    moduleHashes(join(root, "scripts/refresh-references.mjs"), code);
    moduleHashes(join(root, "server/reference-store.mjs"), code);
    const version = {
      files: code,
      harness: hash(readFileSync(fileURLToPath(import.meta.url))),
      fixtures: hash(readFileSync(casesPath)),
      archive: split.source.digest,
      engine: engine.name,
      model: engine.model,
    };
    const fingerprint = hash(JSON.stringify(version));
    const provenance = split.store.metadata();
    console.log(
      JSON.stringify({
        cases: split.cases.length,
        archive: split.source.films.length,
        excluded: split.excluded.map((f) => f.id),
        indexed: provenance.film_count,
        provider: engine.name,
        model: engine.model,
        fingerprint,
      }),
    );
    if (flags.includes("--check")) return;
    assert(
      (await status(engine)).connected,
      "Configured provider could not be reached.",
    );
    mkdirSync(out, { recursive: true });
    let run = existsSync(jsonPath)
      ? JSON.parse(readFileSync(jsonPath, "utf8"))
      : null;
    if (run && run.fingerprint !== fingerprint)
      throw Error(
        "The model, corpus, fixture or implementation changed. Use a new --out directory for a fresh benchmark.",
      );
    run ??= {
      startedAt: stamp(),
      caseCount: split.cases.length,
      fingerprint,
      version,
      archive: {
        total: split.source.films.length,
        indexed: provenance.film_count,
        indexFingerprint: provenance.sha256,
        excluded: split.excluded,
      },
      inputs: split.cases,
      results: [],
      errors: [],
    };
    const subset = flags.includes("--case")
      ? flags[flags.indexOf("--case") + 1]
      : null;
    if (subset && !split.cases.some((c) => c.id === subset))
      throw Error("Unknown case " + subset);
    for (const c of split.cases) {
      if ((subset && c.id !== subset) || run.results.some((r) => r.id === c.id))
        continue;
      const start = Date.now();
      try {
        const traces = [];
        const findEvidence = (query) => {
          const picked = split.store.retrieve(query);
          traces.push(picked.map((f) => f.id));
          return picked;
        };
        const result = await generateReview(
          c.hook,
          split.films,
          AbortSignal.timeout(180000),
          engine,
          c.product,
          { retrieveEvidence: findEvidence },
        );
        assert(
          traces.length,
          "The reviewer did not use the isolated evidence store. Refusing to record an unblinded result.",
        );
        const ids = result.matchedIds;
        assert(Array.isArray(ids), "Missing comparison ID field.");
        assert(
          ids.every(
            (id) =>
              split.byAllowedId.has(id) && traces.some((t) => t.includes(id)),
          ),
          "Evidence came from outside the held-out retrieval run.",
        );
        const refs = ids.map((id) => split.byAllowedId.get(id));
        const checks = metrics(c, result, refs);
        run.results.push({
          ...c,
          finishedAt: stamp(),
          durationMs: Date.now() - start,
          retrievedBatches: traces,
          comparisons: refs.map((f) => ({
            id: f.id,
            company: f.company,
            line: f.line,
            source: f.source,
            gradingMethod: f.gradingMethod,
          })),
          review: result,
          metrics: checks,
        });
        console.log(
          c.id,
          result.decision,
          checks.decisionPass ? "matched" : "miss",
          result.mode,
          Math.round((Date.now() - start) / 1000) + "s",
        );
      } catch (e) {
        run.errors.push({
          id: c.id,
          at: stamp(),
          status: e.status ?? null,
          message: e.message,
          durationMs: Date.now() - start,
        });
        checkpoint(run);
        writeReport(run);
        throw e;
      }
      checkpoint(run);
      writeReport(run);
      await delay(1800);
    }
    if (run.results.length === run.caseCount) run.finishedAt = stamp();
    checkpoint(run);
    writeReport(run);
  } finally {
    split.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
