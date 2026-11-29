import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import seed from "./generated/archive.json" with {type:"json"};
import { createArchiveReader } from "../server/reference-core.mjs";
import { selectReferences } from "../server/reference-selection.mjs";
import { createFeedbackCore, FeedbackError } from "../server/feedback-core.mjs";
import { feedbackSchema } from "../server/feedback-schema.mjs";

export { FeedbackError };

// Expose the small prepared-statement interface used by the local reviewer.
// The Durable Object owns transaction boundaries and the lifetime of every cursor.
function database(storage) {
  const sql = storage.sql;
  return {
    prepare(statement) {
      const rows = (...values) => sql.exec(statement, ...values);
      return {
        get: (...values) => rows(...values).toArray()[0],
        all: (...values) => rows(...values).toArray(),
        iterate: rows,
        run: (...values) => ({ changes: rows(...values).rowsWritten }),
      };
    },
    close() {},
  };
}

const columns = ["id","company","launch","line","pattern","sector","gradingMethod","scoreSource",
  "scores","reasons","technique","source","annotation","scoringVersion","reviewModel"];

function openArchive(storage, db) {
  const sql = storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS manifest(version INTEGER, sha256 TEXT, film_count INTEGER)");
  const version = sql.exec("SELECT * FROM manifest").toArray()[0];
  const { manifest, rows } = seed;
  if (version?.sha256 !== manifest.sha256 || version.version !== manifest.version) {
    storage.transactionSync(() => {
      // Replace only the film index. Feedback, quotas and ticket keys survive a catalog release.
      sql.exec("DROP TABLE IF EXISTS search");
      sql.exec("DROP TABLE IF EXISTS films");
      sql.exec("CREATE TABLE films(id TEXT UNIQUE NOT NULL," + columns.slice(1).map(k=>k+" TEXT").join(",") + ")");
      sql.exec("CREATE INDEX films_editorial ON films(gradingMethod,pattern)");
      sql.exec("CREATE VIRTUAL TABLE search USING fts5(line,terms,sector,company,launch,tokenize='porter unicode61')");
      const insert = "INSERT INTO films(rowid,"+columns.join(",")+") VALUES ("+Array(columns.length+1).fill("?").join(",")+")";
      for (const [idx, row] of rows.entries()) {
        sql.exec(insert, idx+1, ...columns.map(k=>row[k]));
        sql.exec("INSERT INTO search(rowid,line,terms,sector,company,launch) VALUES (?,?,?,?,?,?)",
          idx+1,row.line,row.searchTerms,row.sector,row.company,row.launch);
      }
      sql.exec("DELETE FROM manifest");
      sql.exec("INSERT INTO manifest VALUES (?,?,?)", manifest.version, manifest.sha256, manifest.film_count);
    });
  }
  return createArchiveReader(db);
}

// Encrypt the complete feedback ticket for the browser. A restarted object can redeem
// it without ever writing someone's unshared draft or website context to its database.
function encryptedTickets(sql) {
  let key;
  function getKey() {
    if (!key) {
      sql.exec("CREATE TABLE IF NOT EXISTS ticket_key(id INTEGER PRIMARY KEY CHECK(id=1), material BLOB NOT NULL)");
      let row = sql.exec("SELECT material FROM ticket_key WHERE id=1").toArray()[0];
      if (!row) {
        key = randomBytes(32);
        sql.exec("INSERT INTO ticket_key VALUES (1,?)", new Uint8Array(key).buffer);
      } else key = Buffer.from(row.material);
    }
    return key;
  }
  return {
    seal(payload) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", getKey(), nonce);
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
    },
    valid(value) { return value.length >= 40 && value.length <= 16000 && /^[\w-]+$/.test(value); },
    open(token) {
      try {
        const bytes = Buffer.from(token,"base64url");
        // Reject alternate encodings of the same ticket before using its text as a vote key.
        if (bytes.toString("base64url") !== token) return null;
        const decipher = createDecipheriv("aes-256-gcm",getKey(),bytes.subarray(0,12));
        decipher.setAuthTag(bytes.subarray(12,28));
        return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString("utf8"));
      } catch { return null; }
    },
  };
}

export function createStorage(ctx) {
  const storage = ctx.storage;
  const sql = storage.sql;
  const db = database(storage);
  let archive, openings;
  const feedback = createFeedbackCore({
    open() { sql.exec(feedbackSchema); return db; },
    exists: () => true,
    atomic: (_, write) => storage.transactionSync(write),
    getArchiveOpenings: () => openings ??= seed.rows.map(r=>r.line),
    ticketCodec: encryptedTickets(sql),
  });
  function reserve(client, resource = "review") {
    if (!["review","site","favicon"].includes(resource) || !client) throw Error("Invalid quota scope");
    const now = Date.now(), day = new Date(now).toISOString().slice(0,10);
    sql.exec("CREATE TABLE IF NOT EXISTS usage_events(day TEXT, resource TEXT, client TEXT, at INTEGER)");
    storage.transactionSync(() => {
      sql.exec("DELETE FROM usage_events WHERE day < ?",day);
      const { total, recent } = sql.exec("SELECT count(*) AS total, count(CASE WHEN client=? AND at>? THEN 1 END) AS recent FROM usage_events WHERE resource=?",
        client, now-600_000, resource).one();
      if (recent>=8 || total>=80) throw new FeedbackError(429, recent>=8 ?
        "You've reached the ten-minute limit. Try again shortly." : "Today's request budget is used up. It resets at midnight UTC.");
      sql.exec("INSERT INTO usage_events VALUES (?,?,?,?)", day, resource, client, now);
    });
  }
  return {
    references: input => selectReferences(input,{ choose:feedback.choose, contributed:feedback.examples,
      archive: query => (archive ??= openArchive(storage,db)).retrieve(query) }),
    issue:feedback.issue, record:feedback.record, stats:feedback.stats, reserve,
  };
}
