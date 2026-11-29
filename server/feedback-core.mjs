import { createHash, randomBytes } from "node:crypto";
import { arms, contexts, contextFor, contribution, overlaps, subjectProbability, techniqueFor, version } from "./feedback-rules.mjs";
import { feedbackReasons } from "../src/feedback-reasons.mjs";

const ttl = 30 * 60 * 1000;
const choices = { pair: ["original", "suggested"], keep: ["good", "needs_work"] };
const tokenKey = token => createHash("sha256").update(token).digest("hex");
const words = line => line.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const bin = (n, boundaries) => boundaries.filter(cut => n >= cut).length;

export class FeedbackError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function features(review) {
  if (review?.generation || !["rewrite", "keep"].includes(review?.decision)) return null;
  if (review.reviewStatus != null && !["keep", "edit"].includes(review.reviewStatus)) return null;
  if (review.contextConflict && review.decision === "keep") return null;
  const { reviewedHook, revision, scores } = review;
  if (typeof reviewedHook !== "string" || typeof revision !== "string" ||
      !Array.isArray(scores) || scores.length !== 6 || !scores.every(n => Number.isInteger(n) && n >= 1 && n <= 5)) return null;
  const original = words(reviewedHook), candidate = words(revision);
  if (!original.length || !candidate.length) return null;
  const same = original.join(" ") === candidate.join(" ");
  if ((review.decision === "keep") !== same) return null;
  return {
    kind: same ? "keep" : "pair",
    lengthBand: bin(original.length, [9, 19, 35]),
    lengthChange: bin(candidate.length - original.length, [-7, -2, 3, 8]) - 2,
    questionChange: Number(revision.includes("?")) - Number(reviewedHook.includes("?")),
    numberChange: Number(/\d/.test(revision)) - Number(/\d/.test(reviewedHook)),
    scores: [...scores],
  };
}

export function readVoteReasons(db) {
  // Older databases may be opened by the read-only reporting tool before the next vote.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='vote_reasons'").get()) return [];
  return db.prepare(`SELECT v.kind, v.choice, r.reason, count(*) AS votes
    FROM vote_reasons r JOIN votes v USING (ticket_hash)
    GROUP BY v.kind, v.choice, r.reason
    ORDER BY v.kind, v.choice, r.reason`).all().map(row => ({ ...row }));
}

export function createFeedbackCore({ open, exists, atomic, getArchiveOpenings, ticketCodec,
    now = Date.now, maxTickets = 4096, random = Math.random }) {
  const tickets = new Map();
  const issuedPolicies = new WeakSet();
  let db;
  const database = () => db ??= open();
  const hasState = () => db || exists();
  const dayAt = time => new Date(time).toISOString().slice(0, 10);
  function policyCounts() {
    return hasState() ? database().prepare(`SELECT context,arm,count(*) AS exposures,count(reward) AS rewards,
      coalesce(sum(reward),0) AS positive FROM policy_exposures WHERE version=? GROUP BY context,arm`).all(version) : [];
  }
  function probability(context, rows) {
    const armRow = arm => rows.find(r => r.context === context && r.arm === arm);
    return subjectProbability(armRow("subject"), armRow("technique"));
  }
  function choose(query) {
    const context = contextFor(query);
    let p = 0.5;
    try { p = probability(context, policyCounts()); } catch { /* Optional learning storage may be offline. */ }
    const arm = random() < p ? "subject" : "technique";
    const assignment = Object.freeze({ arm, context, propensity: arm === "subject" ? p : 1 - p, version });
    issuedPolicies.add(assignment);
    return assignment;
  }
  function issue(review, assignment) {
    const data = features(review);
    if (!data) return null;
    const timestamp = now();
    for (const [key, value] of tickets) {
      if (value.expires > timestamp) break;
      clearTimeout(value.cleanup);
      tickets.delete(key);
    }
    // Decline to offer additional feedback until space frees up. Already-issued forms keep working.
    if (tickets.size >= maxTickets) return null;
    // Keep unshared wording in memory or in the authenticated ticket returned to its author.
    // Pre-filter each candidate so known private material never enters the ticket.
    const shareable = { original: review.contextConflict ? null : contribution(review.reviewedHook),
      suggested: data.kind === "pair" ? contribution(review.revision) : null };
    const payload = { data, shareable, expires: timestamp + ttl };
    const token = ticketCodec ? ticketCodec.seal(payload) : randomBytes(32).toString("base64url");
    const key = tokenKey(token);
    if (!ticketCodec) {
      const cleanup = setTimeout(() => tickets.delete(key), ttl);
      cleanup.unref?.();
      tickets.set(key, { ...payload, cleanup });
    }
    const assigned = issuedPolicies.delete(assignment);
    const exposureIds = Object.hasOwn(review, "referenceExposureIds") ? review.referenceExposureIds : review.referencesUsed;
    const exposed = Array.isArray(exposureIds) && exposureIds.some(id => typeof id === "string" && id.trim());
    if (assigned && exposed) {
      try {
        database().prepare("INSERT INTO policy_exposures (ticket_hash,utc_day,version,context,arm,propensity) VALUES (?,?,?,?,?,?)")
          .run(key, dayAt(timestamp), version, assignment.context, assignment.arm, assignment.propensity);
      } catch { /* A failed exposure remains unattributed even if its vote succeeds later. */ }
    }
    return token;
  }
  function saveExample(ticket, choice, day) {
    if (choice === "needs_work") return "ineligible";
    const chosen = ticket.shareable[choice === "suggested" ? "suggested" : "original"];
    if (!chosen) return "ineligible";
    if (overlaps(chosen.line, getArchiveOpenings())) return "duplicate";
    for (const row of db.prepare("SELECT line FROM community_examples").iterate()) {
      if (overlaps(chosen.line, [row.line])) return "duplicate";
    }
    const origin = choice === "good" ? "kept" : choice === "suggested" ? "preferred-suggestion" : "preferred-original";
    const id = "community:" + randomBytes(12).toString("hex");
    db.prepare("INSERT INTO community_examples (id,utc_day,line,technique,origin,consent_version) VALUES (?,?,?,?,?,1)")
      .run(id, day, chosen.line, chosen.technique, origin);
    return "added";
  }
  function record(body) {
    if (body?.consent !== true) throw new FeedbackError(400, "Choose to share feedback before submitting.");
    if (typeof body.token !== "string" || !(ticketCodec ? ticketCodec.valid(body.token) : /^[A-Za-z0-9_-]{43}$/.test(body.token))) throw new FeedbackError(400, "Use the feedback form on your review.");
    const key = tokenKey(body.token);
    const ticket = ticketCodec ? ticketCodec.open(body.token) : tickets.get(key);
    const timestamp = now();
    if (!ticket || ticket.expires <= timestamp) {
      if (ticket) clearTimeout(ticket.cleanup);
      tickets.delete(key);
      throw new FeedbackError(410, "That feedback form has expired.");
    }
    if (ticket.used) throw new FeedbackError(409, "Feedback for this review was already recorded.");
    const { kind, lengthBand, lengthChange, questionChange, numberChange, scores } = ticket.data;
    if (!choices[kind].includes(body.choice)) throw new FeedbackError(400, "Choose one of the options shown for this review.");
    const { reason } = body;
    if (reason != null && (typeof reason !== "string" || !Object.hasOwn(feedbackReasons, reason))) {
      throw new FeedbackError(400, "Choose a listed reason or leave it blank.");
    }
    let exampleStatus;
    try {
      atomic(database(), () => {
        const day = dayAt(timestamp);
        const result = db.prepare("INSERT INTO votes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ticket_hash) DO NOTHING")
          .run(key, day, kind, body.choice, lengthBand, lengthChange, questionChange, numberChange, ...scores);
        if (!result.changes) throw new FeedbackError(409, "Feedback for this review was already recorded.");
        if (reason != null) db.prepare("INSERT INTO vote_reasons (ticket_hash,reason) VALUES (?,?)").run(key, reason);
        db.prepare("UPDATE policy_exposures SET reward=? WHERE ticket_hash=? AND reward IS NULL")
          .run(Number(["good","suggested"].includes(body.choice)), key);
        if (body.shareExample === true) exampleStatus = saveExample(ticket, body.choice, day);
      });
      ticket.used = true;
      delete ticket.shareable;
    } catch (error) {
      if (error instanceof FeedbackError) throw error;
      throw new FeedbackError(503, "Feedback could not be saved. Please try again.");
    }
    return exampleStatus ? { recorded: true, exampleStatus } : { recorded: true };
  }
  function stats() {
    const rows = policyCounts();
    const total = field => rows.reduce((sum,r) => sum + r[field], 0);
    return { policyVersion:version, exposures:total("exposures"), rewardedExposures:total("rewards"), positiveRewards:total("positive"),
      reasons:hasState() ? readVoteReasons(database()) : [],
      examples:hasState() ? database().prepare("SELECT count(*) AS n FROM community_examples").get().n : 0,
      contexts:contexts.map(context => {
        const p = probability(context, rows);
        return { context, arms:arms.map(arm => {
          const row = rows.find(r => r.context === context && r.arm === arm);
          return {arm, probability:arm === "subject" ? p : 1-p, exposures:row?.exposures || 0, rewards:row?.rewards || 0, positive:row?.positive || 0};
        }) };
      }) };
  }
  function examples({hook = "", limit = 1, excludeLines = [], excludeIds = []} = {}) {
    if (!Number.isInteger(limit) || limit <= 0 || !hasState() || typeof hook !== "string" || !hook.trim()) return [];
    const max = Math.min(2, limit);
    const technique = techniqueFor(hook);
    const excluded = [hook,...(Array.isArray(excludeLines) ? excludeLines : [])];
    const ids = new Set(Array.isArray(excludeIds) ? excludeIds : []);
    const selected = [];
    const query = database().prepare(`SELECT id,line,technique,origin FROM community_examples
      WHERE technique=? ORDER BY utc_day DESC, id`);
    for (const row of query.iterate(technique)) {
      if (ids.has(row.id) || overlaps(row.line, excluded)) continue;
      selected.push({ ...row, kind:"community-technique", provenance:"Explicitly shared after a review preference vote" });
      excluded.push(row.line);
      if (selected.length >= max) break;
    }
    return selected;
  }
  return { choose, issue, record, stats, examples, close() {
    db?.close();
    db = undefined;
    for (const ticket of tickets.values()) clearTimeout(ticket.cleanup);
    tickets.clear();
  } };
}
