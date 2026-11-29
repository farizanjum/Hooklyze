import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { feedbackPath, readVoteReasons } from "../server/feedback.mjs";

const axes = ["clarity", "stakes", "specificity", "curiosity", "pattern", "payoff"];
const round = n => Math.round(n * 10000) / 10000;
const daysOf = rows => [...new Set(rows.map(row => row.utc_day))].sort();
const target = row => Number(row.choice === "suggested");
const sum = numbers => numbers.reduce((total, n) => total + n, 0);

function tally(rows, positive) {
  const total = rows.length, selected = rows.filter(r => r.choice === positive).length;
  if (!total) return { total, [positive]: selected, share: null };
  return { total, [positive]: selected, share: round(selected / total) };
}

function vector(r) {
  return [1, (r.length_band - 1.5) / 1.5, r.length_change / 2, r.question_change, r.number_change,
    ...axes.map(axis => (r[axis] - 3) / 2)];
}
const sigmoid = z => 1 / (1 + Math.exp(-z));
const dot = (a, b) => sum(a.map((v, i) => v * b[i]));

// Fit only on earlier whole UTC days. The intercept is unpenalized. The features and
// regularization are fixed before evaluating the later days.
function fit(training, baseline) {
  const inputs = training.map(row => ({ x: vector(row), y: target(row) }));
  const w = Array(inputs[0].x.length).fill(0);
  w[0] = Math.log(baseline / (1 - baseline));
  for (let step = 0; step < 200; step++) {
    const gradient = w.map((weight, i) => i ? 0.08 * weight : 0);
    for (const { x, y } of inputs) {
      const error = (sigmoid(dot(w, x)) - y) / inputs.length;
      for (let i = 0; i < x.length; i++) gradient[i] += error * x[i];
    }
    for (let i = 0; i < w.length; i++) w[i] -= 0.5 * gradient[i];
  }
  return row => sigmoid(dot(w, vector(row)));
}

function losses(probability, label) {
  const p = Math.min(1 - 1e-9, Math.max(1e-9, probability));
  return { log: -(label ? Math.log(p) : Math.log(1 - p)), brier: (p - label) ** 2 };
}

export function evaluateFeedback(rows) {
  const pairs = rows.filter(r => r.kind === "pair");
  const kept = rows.filter(r => r.kind === "keep");
  const days = daysOf(pairs);
  const split = Math.min(Math.floor(days.length * 0.75), days.length - 2);
  const firstHoldout = split >= 3 ? days[split] : null;
  const train = firstHoldout ? pairs.filter(r => r.utc_day < firstHoldout) : [];
  const holdout = firstHoldout ? pairs.filter(r => r.utc_day >= firstHoldout) : [];
  const validation = {
    status: "insufficient_data", firstHoldoutDay: firstHoldout, trainingPairs: train.length, heldOutPairs: holdout.length,
    requirements: "At least 80 training pairs across 3 earlier days, 30 evaluation pairs across 2 later days, and both choices in each split.",
    benchmark: "Intercept-only preference rate estimated from the training split.",
    passRule: "Mean held-out log loss must improve by at least 0.02 and Brier score must also improve.",
  };
  const report = { pairwise: tally(pairs, "suggested"), kept: tally(kept, "good"), validation,
    appliedToReviews: false, interpretation: "Opt-in votes describe participants. A person can review again. No identity or draft text is collected for grouping repeat participants or similar drafts." };
  if (train.length < 80 || holdout.length < 30 || [train, holdout].some(list => new Set(list.map(target)).size < 2)) return report;
  const baseline = (1 + sum(train.map(target))) / (2 + train.length);
  const predict = fit(train, baseline);
  const evaluate = predictor => {
    const values = holdout.map(r => losses(predictor(r), target(r)));
    return { logLoss: sum(values.map(v => v.log)) / values.length, brier: sum(values.map(v => v.brier)) / values.length };
  };
  const base = evaluate(() => baseline), model = evaluate(predict);
  validation.status = base.logLoss - model.logLoss >= 0.02 && model.brier < base.brier ? "offline_gate_passed" : "offline_gate_failed";
  for (const [key, value] of [["baseline", base], ["model", model]]) {
    validation[key] = { logLoss: round(value.logLoss), brier: round(value.brier) };
  }
  return report;
}

export function readFeedbackReport(path = feedbackPath) {
  if (!existsSync(path)) return { ...evaluateFeedback([]), reasons: [] };
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const report = evaluateFeedback(db.prepare(`SELECT utc_day,kind,choice,length_band,length_change,question_change,number_change,
      clarity,stakes,specificity,curiosity,pattern,payoff FROM votes`).all());
    return { ...report, reasons: readVoteReasons(db) };
  } finally { db.close(); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const path = process.argv[2] ? resolve(process.argv[2]) : feedbackPath;
  console.log(JSON.stringify(readFeedbackReport(path), null, 2));
}
