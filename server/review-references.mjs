import { chooseReferencePolicy, readFeedbackExamples } from "./feedback.mjs";
import { retrieveArchiveEvidence } from "./reference-store.mjs";

import { selectReferences } from "./reference-selection.mjs";

export function reviewReferences(input, overrides = {}) {
  return selectReferences(input, { choose: chooseReferencePolicy, archive: retrieveArchiveEvidence,
    contributed: readFeedbackExamples, ...overrides });
}
