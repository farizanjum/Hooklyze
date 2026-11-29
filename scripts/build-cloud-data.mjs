import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { readReferenceSources } from "./refresh-references.mjs";

const db = new DatabaseSync(new URL("../data/references.sqlite", import.meta.url), {readOnly: true});
try {
  const manifest = db.prepare("SELECT * FROM manifest").get();
  const { films, digest } = readReferenceSources();
  if (manifest.version !== 4 || manifest.film_count !== films.length || manifest.sha256 !== digest) {
    throw Error("The archive index is stale. Run node scripts/refresh-references.mjs and rebuild.");
  }
  const rows = db.prepare("SELECT films.*, search.terms AS searchTerms FROM films JOIN search ON search.rowid=films.rowid ORDER BY films.rowid").all();
  if (rows.length !== manifest.film_count) throw Error("Incomplete search index");
  const dir = new URL("../cloud/generated/", import.meta.url);
  mkdirSync(dir, {recursive: true});
  writeFileSync(new URL("archive.json",dir), JSON.stringify({manifest, rows}));
  console.log("Prepared " + rows.length + " public reference records.");
} finally {
  db.close();
}
