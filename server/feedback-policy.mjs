import { readFileSync } from "node:fs";
export * from "./feedback-rules.mjs";

let archived;
export function archiveOpenings() {
  archived ??= ["hooks", "catalog"].flatMap(name => JSON.parse(
    readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8").replace(/^\uFEFF/, "")
  ).map(film => film.line).filter(Boolean));
  return archived;
}
