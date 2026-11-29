import test from "node:test";
import assert from "node:assert/strict";
import { reviewReferences } from "./review-references.mjs";

const hook = "Try taking a picture of your ticket.";
const films = [{ id: "one", line: "Is your watch stuck again?" }, { id: "two", line: "I know the answer." }];
const example = { id: "community:123", line: "Why is the garden still frozen?", technique: "Question" };

test("the assigned technique strategy can supply one consented precedent beside a real film", () => {
  let assignments = 0;
  const options = reviewReferences({ hook }, {
    choose: () => { assignments++; return { arm: "technique" }; },
    archive: query => { assert.equal(query.strategy, "technique"); return films; },
    contributed: () => [example],
  });
  for (let pass = 0; pass < 2; pass++) {
    const results = options.retrieveEvidence({ hook, limit: 2 });
    assert.deepEqual(results.map(result => result.id), ["one", example.id]);
    assert.equal(results[1].gradingMethod, "community-preference");
  }
  assert.equal(assignments, 1);
});

test("no community query on subject strategy or if learning is offline", () => {
  for (const choose of [() => ({ arm: "subject" }), () => { throw Error("unavailable"); }]) {
    const options = reviewReferences({ hook }, {
      choose, archive: query => { assert.equal(query.strategy, "subject"); return films; },
      contributed: () => assert.fail("community must be opt-in to this strategy"),
    });
    assert.deepEqual(options.retrieveEvidence({ hook }), films);
  }
});

test("a draft, held-out line, or returned film cannot reenter through the community pool", () => {
  const heldOut = "Your back door has been open for fifteen minutes.";
  for (const line of [hook, heldOut, films[0].line]) {
    const options = reviewReferences({ hook }, {
      choose: () => ({ arm: "technique" }), archive: () => films, contributed: () => [{ ...example, line }],
    });
    assert.deepEqual(options.retrieveEvidence({ hook, excludeLines: [heldOut] }), films);
  }
});
