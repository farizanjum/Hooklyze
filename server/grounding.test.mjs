import test from "node:test";
import assert from "node:assert/strict";
import { announcementCut, groundedEdit } from "./grounding.mjs";

const ungrounded = { editChoice: "trim", revision: "They fired us right after launch.", nextBeat: "cause", missingDetail: "action", specificity: { score: 4 } };

test("retains an earned line even if the model invents an event or drops a fact", () => {
  for (const line of [
    "Our first customer fired us after two days.",
    "They did not save $18.50 in the first 24 hours.",
    "O'Brien said we couldn't launch until 6:30 on Sunday.",
  ]) {
    const edit = groundedEdit(line, ungrounded);
    assert.equal(edit.kind, "keep");
    assert.equal(edit.revision, line);
  }
});

test("can remove a complete announcement wrapper and retain the exact event", () => {
  const edit = groundedEdit("We are excited to announce that three nurses spent Sunday retyping the same discharge note.", ungrounded);
  assert.equal(edit.kind, "cut");
  assert.equal(edit.revision, "Three nurses spent Sunday retyping the same discharge note.");
});

test("marks a missing fact explicitly, keeping any supplied subject matter", () => {
  const vague = groundedEdit("Introducing the future of seamless innovation.", ungrounded);
  assert.equal(vague.kind, "slot");
  assert.match(vague.revision, /\[.+?\]/);
  const partial = groundedEdit("Our shipping tool handles it.", { ...ungrounded, editChoice: "fill", specificity: { score: 2 } });
  assert.equal(partial.kind, "slot");
  assert.ok(partial.revision.startsWith("Our shipping tool handles it. ["));
});

test("does not trim an announcement into a dangling noun or relative clause", () => {
  for (const draft of ["We’re pleased to announce a travel desk.", "We’re happy to share a calendar that can sync with your phone.", "We are excited to announce our new collection for next Friday."]) {
    assert.equal(announcementCut(draft), null);
  }
});
