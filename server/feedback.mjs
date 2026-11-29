import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createFeedbackCore } from "./feedback-core.mjs";
import { archiveOpenings } from "./feedback-policy.mjs";
import { feedbackSchema } from "./feedback-schema.mjs";
export { FeedbackError, readVoteReasons } from "./feedback-core.mjs";

export const feedbackPath = resolve(process.env.COLD_OPEN_STATE_DIR || fileURLToPath(new URL("../.local/", import.meta.url)), "feedback.sqlite");
function openVotes(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // SQLite inherits the mode of the pre-created file on filesystems with POSIX permissions.
  const fd = openSync(path, "a", 0o600);
  closeSync(fd);
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;");
    db.exec(feedbackSchema);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function createFeedbackService({ path = feedbackPath, getArchiveOpenings = archiveOpenings, ...options } = {}) {
  return createFeedbackCore({ ...options, getArchiveOpenings, open: () => openVotes(path),
    exists: () => existsSync(path), atomic(db, write) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = write();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    } });
}

const feedback = createFeedbackService();
export const issueFeedbackToken = feedback.issue;
export const recordReviewFeedback = feedback.record;
export const chooseReferencePolicy = feedback.choose;
export const getFeedbackStats = feedback.stats;
export const readFeedbackExamples = feedback.examples;
