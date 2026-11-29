import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { auditCorpus, selectSample, verifySourceCapture } from "./export-opening-reviews.mjs";

const load = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"));
const taxonomy = load("techniques");
const originals = load("hooks");
const film = load("catalog")[0];
const review = {
  id: film.id, line: film.line, cue: film.line, techniqueIds: ["assertion"], move: "The speaker states a premise.",
  caveat: "The excerpt leaves the outcome open.", recommendedExample: false, scores: [1,2,3,4,5,1],
  reasons: ["One", "Two", "Three", "Four", "Five", "Six"], reviewModel: "test-model", reviewVersion: "test",
  auditNote: "Changed the label after reading the opening."
};
const check = (r, source = film) => auditCorpus([], [source], [r], taxonomy);
test("bulk uses the newly supplied scores, preserves any editorial revision note, and checks original records independently", () => {
  const report = auditCorpus(originals,[film],[review],taxonomy);
  assert.deepEqual(report.errors, []);
  assert.equal(report.rows.length, originals.length + 1);
  assert.deepEqual(report.rows.at(-1).scores, review.scores);
  assert.equal(report.rows.at(-1).auditNote, review.auditNote);
  assert.deepEqual(report.models, { "test-model": 1 });
});
test("an exact line, excerpt cue, original transcript and complete source identity are independently required", () => {
  for (const invalid of [
    {...review,line:film.line+"."}, {...review,cue:"unattested TEST phrase"}, {...review,reviewModel:""}, {...review,id:"different-id"}
  ]) assert.ok(check(invalid).errors.length>0);
  for (const invalid of [
    {...film,source:"javascript:untrusted()"}, {...film,line:null}, {...film,hookEnd:film.duration+500},
    {...film,openingSegments:[{start:0,end:1,text:"unrelated"}]}
  ]) assert.ok(check(review,invalid).errors.length>0);
  assert.ok(auditCorpus([], [film], [], taxonomy).errors.length);
});
test("score, technique and use validation fail closed", () => {
  for (const invalid of [
    {...review,scores:[5,5,5,5,5,6]}, {...review,reasons:Array(6).fill("Same reason")}, {...review,techniqueIds:["unknown"]},
    {...review,techniqueIds:["no-clear-move"],recommendedExample:true}, {...review,recommendedExample:"false"}
  ]) assert.ok(check(invalid).errors.length>0);
});
test("separate films with the same words retain separate records and earn a duplicate-text disclosure", () => {
  const other = {...film,id:"another-film",source:"https://example.com/another-film",directory:"https://example.com/another-listing"};
  const report=auditCorpus([], [film,other], [review,{...review,id:other.id}], taxonomy);
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.warnings[0].ids,[film.id,other.id]);
  const a=selectSample(report.rows),b=selectSample([...report.rows].reverse());
  assert.deepEqual(a,b);
  assert.ok(a.every(s=>/^[0-9a-f]{16}$/.test(s.hash)));
});
test("a later quote cannot pass as a capture's opening, even if its words appear verbatim", () => {
  const capture = { directory: film.directory, launch_url: film.source, transcript_segments: film.openingSegments };
  assert.doesNotThrow(() => verifySourceCapture(film,capture));
  const earlier = { start:0, end:1, text:"An earlier spoken passage." };
  assert.throws(() => verifySourceCapture(film, { ...capture, transcript_segments: [earlier,...film.openingSegments] }));
  assert.throws(() => verifySourceCapture(film, { ...capture, directory:"https://example.com/other" }));
});
