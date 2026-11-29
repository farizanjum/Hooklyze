import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { readReferenceSources, refreshReferences } from "../scripts/refresh-references.mjs";
import { nearDuplicateOpening, openArchiveEvidence } from "./reference-store.mjs";
import { getFilms, handleFilmRead } from "./catalog.mjs";

const store = openArchiveEvidence();
const { films, digest } = readReferenceSources();
after(() => store.close());

test("every source record, quote, six-axis review and grading method is indexed", () => {
  const metadata = store.metadata();
  assert.equal(metadata.film_count, films.length);
  assert.equal(metadata.sha256, digest);
  const db = new DatabaseSync(fileURLToPath(new URL("../data/references.sqlite", import.meta.url)), { readOnly: true });
  try {
    const stored = new Map(db.prepare("SELECT * FROM films").all().map(row => [row.id, row]));
    assert.equal(stored.size, films.length);
    assert.equal(db.prepare("SELECT count(*) AS n FROM search").get().n, stored.size);
    for (const source of films) {
      const row = stored.get(source.id);
      assert.equal(row.line, source.line);
      assert.equal(row.source, source.source);
      assert.equal(row.gradingMethod, source.gradingMethod);
      assert.equal(row.scoringVersion, source.scoringVersion || null);
      assert.equal(row.reviewModel, source.reviewModel || null);
      assert.deepEqual(JSON.parse(row.reasons), source.reasons);
      assert.deepEqual(JSON.parse(row.scores), source.scores);
    }
  } finally { db.close(); }
});

test("editorial references win relevant topic matches; specialist topics can use the broader archive", () => {
  const examples = [
    ["Research recently funded startups and build a prospecting spreadsheet.", "polar-for-gtm"],
    ["Open source agent skills for marketing emails and founder launch copy.", "opendirectory"],
    ["Design branded pitch decks and presentation slides.", "moda-design-agent"],
  ];
  for (const [description, id] of examples) {
    const [best] = store.retrieve({ product: { description }, limit: 1 });
    assert.equal(best.id, id);
    assert.equal(best.gradingMethod, "editorial");
    assert.equal(best.matchBasis, "subject wording");
    assert.ok(best.technique && best.scoreSource && best.reasons.length === 6);
  }
  const [robot] = store.retrieve({ hook: "Warehouse robots move cartons to a conveyor belt.", limit: 1 });
  assert.ok(["local-rubric", "transcript-review"].includes(robot.gradingMethod));
  assert.match(robot.line, /robot/i);
  assert.match(robot.scoreSource, /automated|transcript/i);
});

test("raw and excerpted held-out lines, including copies under another ID, are excluded", () => {
  const film = films.find(f => f.id === "opendirectory");
  assert.ok(nearDuplicateOpening(film.line, film.openingSegments[0].text));
  assert.ok(nearDuplicateOpening("Your AI agent is genuinely bad at marketing.", film.line));
  assert.ok(nearDuplicateOpening("Your product has an audince.", "Your product has an audience."));
  assert.ok(!nearDuplicateOpening("This email is hard to write.", "The accountant finished the forecast."));
  for (const option of [{ hook: film.line }, { hook: film.openingSegments[0].text }, { excludeIds: [film.id] }, { excludeLines: [film.line] }]) {
    const examples = store.retrieve({ product: "open source agent skills for marketing", ...option });
    assert.ok(examples.length > 0);
    for (const ref of examples) {
      assert.notEqual(ref.id, film.id);
      assert.ok(!nearDuplicateOpening(ref.line, film.line));
    }
  }
});

test("an unmatched query produces no subject evidence; form or diagnosis matches are labeled", () => {
  assert.deepEqual(store.retrieve({ hook: "Sfjowazk" }), []);
  assert.deepEqual(store.retrieve({}), []);
  assert.deepEqual(store.retrieve({ hook: '"() OR NOT !!!' }), []);
  const refs = store.retrieve({ hook: "Sfjowazk?", diagnosis: { problem: "vague claim" }, limit: 3 });
  assert.equal(refs.length, 3);
  assert.ok(refs.every(f => ["opening form", "diagnosed technique"].includes(f.matchBasis)));
  assert.ok(refs.every(f => f.techniqueCue && f.line.includes(f.techniqueCue) && f.techniqueCaveat && f.technique));
  assert.equal(new Set(refs.map(f => f.company)).size, refs.length);
});

test("technique retrieval ignores product vocabulary, carries observable cues and excludes qualified cases and held-out lines", () => {
  const options = { strategy: "technique", diagnosis: { problem: "missing action" }, limit: 3 };
  const initial = store.retrieve({ ...options, product: "pharmaceutical packaging" });
  const other = store.retrieve({ ...options, product: "operating system interrupts" });
  assert.deepEqual(initial, other);
  assert.equal(initial.length, 3);
  for (const r of initial) {
    assert.ok(["editorial", "transcript-review"].includes(r.gradingMethod));
    assert.equal(r.recommendedExample, true);
    assert.ok(r.techniqueLabels.length > 0 && r.line.includes(r.techniqueCue));
    assert.ok(r.techniqueCaveat);
    assert.equal(r.matchBasis, "diagnosed technique");
  }
  const blocked = store.retrieve({ ...options, excludeLines: [initial[0].line] });
  assert.ok(blocked.every(r => r.id !== initial[0].id));
  assert.deepEqual(store.retrieve({ strategy: "technique", product: "marketing agency" }), []);
  const reversal = store.retrieve({ strategy: "technique", techniqueIds: ["reversal"] });
  assert.ok(reversal.length > 0 && reversal.every(f => f.techniqueLabels.includes("Comic reversal")));
});

test("web list and detail expose the same reviews, versions and sources as the index", () => {
  const req = { method: "GET", headers: {} };
  let response;
  const res = { writeHead(status) { assert.equal(status, 200); }, end(body) { response = JSON.parse(body); } };
  handleFilmRead(req, res, "/api/films");
  const summaries = new Map(response.map(film => [film.id, film]));
  assert.equal(summaries.size, films.length);
  assert.deepEqual(getFilms().map(f => f.id), films.map(f => f.id));
  for (const film of films) {
    const summary = summaries.get(film.id);
    assert.equal(summary.gradingMethod, film.gradingMethod);
    assert.equal(summary.scoringVersion, film.scoringVersion);
    assert.deepEqual(summary.scores, film.scores);
    if (film.techniques?.length) assert.deepEqual(summary.techniqueLabels, film.techniques.map(t => t.label));
  }
  const film = films.find(f => f.gradingMethod === "transcript-review") || films[0];
  handleFilmRead(req, res, "/api/films/" + film.id);
  assert.deepEqual(response, film);
});

test("optional sidecar matches exact ID and line, preserves other grades, and isolates benchmark copies", () => {
  const dir = mkdtempSync(join(tmpdir(), "hooklyze-transcript-"));
  const database = join(dir, "test.sqlite");
  const write = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
  const base = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url), "utf8"))[0];
  const original = films.find(f => f.id === "opendirectory");
  const makeReview = row => ({ id: row.id, line: row.line, techniqueIds: ["anecdote"], cue: row.line.slice(0, 8), reviewModel: "test-model", reviewVersion: "transcript-review-v1",
    move: "Start with a particular incident.", caveat: "The outcome remains unstated.", recommendedExample: true,
    scores: [2, 2, 4, 3, 4, 2], reasons: ["Opening", "Cost", "Detail", "Question", "Form", "Payoff"] });
  const fragment = { ...base, id: "limited-clip", company: "Limited", line: "Hello there." };
  const edited = { ...base, id: "changed" };
  let open;
  try {
    write("hooks.json", [original]);
    write("catalog.json", [base, fragment, edited]);
    assert.equal(readReferenceSources(dir).films.find(f => f.id === base.id).gradingMethod, "local-rubric");
    const review = { ...makeReview(base), auditNote: "Corrected an unsupported assumption about delivery." };
    const rows = [review, { ...makeReview(fragment), techniqueIds: ["no-clear-move"], recommendedExample: false },
      { ...makeReview(edited), line: base.line.toUpperCase() }, makeReview(original)];
    write("catalog-reviews.json", rows);
    const { films: joined } = readReferenceSources(dir);
    const approved = joined.find(f => f.id === base.id);
    assert.deepEqual(approved.scores, review.scores);
    assert.deepEqual(approved.reasons, review.reasons);
    assert.equal(approved.source, base.source);
    assert.equal(approved.take, review.move);
    assert.equal(approved.scoreNote, review.caveat);
    assert.equal(approved.auditNote, review.auditNote);
    assert.match(approved.scoreSource, /second text-only review/);
    assert.equal(joined[0].gradingMethod, "editorial");
    assert.equal(joined.at(-1).gradingMethod, "local-rubric");
    assert.equal(joined.at(-1).editorialAnnotation, undefined);
    refreshReferences(dir, database);
    open = openArchiveEvidence(database);
    const matches = open.retrieve({ strategy: "technique", techniqueIds: ["anecdote"] });
    assert.deepEqual(matches.map(f => f.id), [base.id]);
    assert.equal(matches[0].gradingMethod, "transcript-review");
    assert.equal(matches[0].scoringVersion, "transcript-review-v1");
    assert.equal(matches[0].reviewModel, "test-model");
    assert.deepEqual(open.retrieve({ strategy: "technique", techniqueIds: ["no-clear-move"] }), []);
    write("catalog-reviews.json", [{ ...rows[1], recommendedExample: true }]);
    assert.throws(() => refreshReferences(dir, database), /Invalid transcript review/);
    assert.equal(open.retrieve({ strategy: "technique", techniqueIds: ["anecdote"] }).length, 1);
    // The benchmark exports an already joined subset without a sidecar.
    rmSync(join(dir, "catalog-reviews.json"));
    write("catalog.json", [approved]);
    refreshReferences(dir, database);
    assert.equal(open.metadata().film_count, 2);
    assert.equal(open.retrieve({ strategy: "technique", techniqueIds: ["anecdote"] })[0].gradingMethod, "transcript-review");
  } finally {
    open?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refresh is reproducible, publishes changes to current readers and rolls back incomplete rows", () => {
  const dir = mkdtempSync(join(tmpdir(), "hooklyze-reference-"));
  const pathname = join(dir, "test.sqlite");
  const original = films.find(f => f.id === "polar-for-gtm");
  const otherFilms = films.slice(0, 6);
  const write = list => writeFileSync(join(dir, "hooks.json"), JSON.stringify(list));
  let open;
  try {
    write([original, ...otherFilms]); writeFileSync(join(dir, "catalog.json"), "[]");
    const first = refreshReferences(dir, pathname);
    assert.deepEqual(refreshReferences(dir, pathname), first);
    open = openArchiveEvidence(pathname);
    write([original, { ...original, id: "duplicate-cut", company: "Another publisher" }, ...otherFilms]);
    refreshReferences(dir, pathname);
    assert.equal(open.metadata().film_count, otherFilms.length + 2);
    assert.deepEqual(open.retrieve({ product: "prospecting spreadsheet", excludeIds: [original.id] }), []);
    write([original, { ...original, id: "broken", line: "" }]);
    assert.throws(() => refreshReferences(dir, pathname), /Incomplete/);
    assert.equal(open.metadata().film_count, otherFilms.length + 2);
    assert.equal(open.retrieve({ product: "prospecting spreadsheet" }).length, 1);
  } finally {
    open?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
