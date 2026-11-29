import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { dataDirectory, describeTechniques, readArchiveSources } from "../server/techniques.mjs";

export const referenceSchemaVersion = 4;
export const readReferenceSources = readArchiveSources;

export function refreshReferences(directory = dataDirectory, destination = join(directory, "references.sqlite")) {
  const { films, digest } = readReferenceSources(directory);
  const db = new DatabaseSync(destination);
  try {
    db.exec("PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE");
    db.exec("CREATE TABLE IF NOT EXISTS manifest (version INTEGER, sha256 TEXT, film_count INTEGER)");
    const current = db.prepare("SELECT * FROM manifest").get();
    if (current?.sha256 !== digest || current.version !== referenceSchemaVersion) {
      db.exec(`
        DROP TABLE IF EXISTS search;
        DROP TABLE IF EXISTS films;
        DELETE FROM manifest;
        CREATE TABLE films (
          id TEXT NOT NULL UNIQUE, company TEXT NOT NULL, launch TEXT NOT NULL, line TEXT NOT NULL,
          pattern TEXT NOT NULL, sector TEXT NOT NULL, gradingMethod TEXT NOT NULL, scoreSource TEXT NOT NULL,
          scores TEXT NOT NULL, reasons TEXT NOT NULL, technique TEXT NOT NULL, source TEXT NOT NULL, annotation TEXT,
          scoringVersion TEXT, reviewModel TEXT
        );
        CREATE INDEX films_editorial ON films(gradingMethod, pattern);
        CREATE VIRTUAL TABLE search USING fts5(line, terms, sector, company, launch, tokenize = 'porter unicode61');
      `);
      const insert = db.prepare("INSERT INTO films VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
      const index = db.prepare("INSERT INTO search(rowid,line,terms,sector,company,launch) VALUES (?,?,?,?,?,?)");
      for (const film of films) {
        const { id, company, launch, line, pattern, sector, scores, reasons, gradingMethod, source } = film;
        if (![id, company, launch, line, pattern, sector, source].every(s => typeof s === "string" && s.trim())
          || !["editorial", "transcript-review", "local-rubric"].includes(gradingMethod)
          || scores?.length !== 6 || !scores.every(s => Number.isInteger(s) && s >= 1 && s <= 5)
          || reasons?.length !== 6 || !reasons.every(s => typeof s === "string" && s.trim())) {
          throw Error(`Incomplete source evidence for ${id || "an unknown film"}.`);
        }
        const scoreSource = film.scoreSource || (gradingMethod === "editorial" ? "Editorial review" : "Automated text-cue estimate");
        const note = film.editorialAnnotation;
        const labels = describeTechniques(film).map(t => t.label);
        if (note && (!note.cue || !line.includes(note.cue) || !note.move || !note.caveat ||
            typeof note.recommendedExample !== "boolean" || (!labels.length && note.recommendedExample) ||
            !["editorial", "transcript-review"].includes(gradingMethod))) {
          throw Error(`Invalid technique evidence for ${id}.`);
        }
        const { lastInsertRowid } = insert.run(id, company, launch, line, pattern, sector, gradingMethod,
          scoreSource, JSON.stringify(scores), JSON.stringify(reasons), note?.move || film.take || reasons[4], source, note ? JSON.stringify(note) : null,
          film.scoringVersion || null, film.reviewModel || null);
        index.run(lastInsertRowid, line, [...(film.terms || []), ...labels].join(" "), sector, company, launch);
      }
      db.prepare("INSERT INTO manifest VALUES (?,?,?)").run(referenceSchemaVersion, digest, films.length);
      db.exec("INSERT INTO search(search) VALUES ('optimize')");
    }
    const indexed = db.prepare("SELECT count(*) AS n FROM search").get().n;
    const provenance = Object.fromEntries(db.prepare("SELECT gradingMethod, count(*) AS n FROM films GROUP BY gradingMethod")
      .all().map(({ gradingMethod, n }) => [gradingMethod, n]));
    if (indexed !== films.length || Object.values(provenance).reduce((total, n) => total + n, 0) !== indexed) {
      throw Error("The reference index does not contain every film.");
    }
    db.exec("COMMIT");
    return { destination, indexed, provenance, sha256: digest };
  } finally {
    // Closing also rolls back an incomplete refresh. Readers see a complete generation.
    db.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const destination = process.argv[2] ? resolve(process.argv[2]) : join(dataDirectory, "references.sqlite");
  const directory = process.argv[3] ? resolve(process.argv[3]) : dataDirectory;
  console.log(JSON.stringify(refreshReferences(directory, destination), null, 2));
}
