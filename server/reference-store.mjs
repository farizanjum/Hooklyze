import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createArchiveReader } from "./reference-core.mjs";
export { nearDuplicateOpening } from "./reference-core.mjs";

const defaultPath = fileURLToPath(new URL("../data/references.sqlite", import.meta.url));
export function openArchiveEvidence(path = defaultPath) {
  return createArchiveReader(new DatabaseSync(path, { readOnly: true }));
}

let store;
export function retrieveArchiveEvidence(options) {
  store ??= openArchiveEvidence();
  return store.retrieve(options);
}
