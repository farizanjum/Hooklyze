import taxonomy from "../data/techniques.json" with { type: "json" };
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export { taxonomy };
export const dataDirectory = fileURLToPath(new URL("../data/", import.meta.url));
export const sourceNames = ["hooks.json", "catalog.json", "catalog-reviews.json"];
const transcriptVersion = "transcript-review-v1";
const transcriptAttribution = "AI-assisted review of the archived opening transcript.";

export function describeTechniques(film) {
  const annotation = film.editorialAnnotation;
  if (!annotation) return [];
  return annotation.techniqueIds.map(id => {
    const item = taxonomy[id];
    if (!item) throw Error(`Unknown opening technique ${id} on ${film.id}`);
    return { id, label: item.label, definition: item.definition };
  });
}

function readJSON(path, optional) {
  let data;
  try { data = readFileSync(path); }
  catch (error) {
    if (optional && error.code === "ENOENT") return null;
    throw error;
  }
  const rows = JSON.parse(data.toString("utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(rows)) throw Error("Expected an array in " + path);
  return { data, rows };
}

function applyReview(film, review) {
  // New source text invalidates the entire sidecar row, including its grades.
  if (!review || review.line !== film.line) return film;
  const { techniqueIds, cue, move, caveat, recommendedExample, scores, reasons } = review;
  const text = value => typeof value === "string" && Boolean(value.trim());
  if (!text(cue) || !film.line.includes(cue) || !text(move) || !text(caveat)
      || typeof recommendedExample !== "boolean" || !Array.isArray(techniqueIds)
      || techniqueIds.some(id => !Object.hasOwn(taxonomy, id)) || new Set(techniqueIds).size !== techniqueIds.length
      || (recommendedExample && !techniqueIds.length)
      || (techniqueIds.includes("no-clear-move") && (recommendedExample || techniqueIds.length !== 1))
      || (review.reviewVersion !== undefined && review.reviewVersion !== transcriptVersion)
      || (review.reviewModel !== undefined && !text(review.reviewModel))
      || !Array.isArray(scores) || scores.length !== 6 || !scores.every(n => Number.isInteger(n) && n >= 1 && n <= 5)
      || !Array.isArray(reasons) || reasons.length !== 6 || !reasons.every(text)) {
    throw Error("Invalid transcript review for " + film.id);
  }
  const annotation = { techniqueIds, cue, move, caveat, recommendedExample };
  const audited = text(review.auditNote);
  return { ...film, gradingMethod: "transcript-review", scoringVersion: transcriptVersion,
    scoreSource: audited ? transcriptAttribution + " Corrected in a second text-only review." : transcriptAttribution,
    ...(review.reviewModel ? { reviewModel: review.reviewModel } : {}),
    ...(audited ? { auditNote: review.auditNote } : {}),
    scores, reasons, editorialAnnotation: annotation, take: move, read: move, fix: null, cardNote: move, scoreNote: caveat };
}

// The web API, search index and physically isolated benchmark rebuilds use the same join.
export function readArchiveSources(directory = dataDirectory, { optionalCatalog = false } = {}) {
  const files = sourceNames.map((name, index) => readJSON(join(directory, name), index === 2 || (optionalCatalog && index === 1)));
  const digest = createHash("sha256").update(JSON.stringify(taxonomy)).update("\0");
  files.forEach((file, i) => { if (file) digest.update(sourceNames[i]).update("\0").update(file.data).update("\0"); });
  const reviews = new Map();
  for (const review of files[2]?.rows || []) {
    if (!review?.id || reviews.has(review.id)) throw Error("Duplicate or missing transcript review ID.");
    reviews.set(review.id, review);
  }
  const unique = new Set();
  const films = [];
  for (const [i, file] of files.slice(0, 2).entries()) {
    for (const row of file?.rows || []) {
      if (!row.id || unique.has(row.id)) throw Error("Each launch needs a unique film ID.");
      unique.add(row.id);
      // Original editorial films are never overridden by transcript-only reviews.
      const film = i === 0 ? { ...row, gradingMethod: "editorial" } : applyReview(row, reviews.get(row.id));
      films.push(film.editorialAnnotation ? { ...film, techniques: describeTechniques(film) } : film);
    }
  }
  return { films, digest: digest.digest("hex") };
}
