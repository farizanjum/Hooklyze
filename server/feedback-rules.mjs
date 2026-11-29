import { nearDuplicateOpening } from "./reference-core.mjs";

export const version = "reference-policy-v1";
export const arms = ["subject", "technique"];
export const contexts = ["draft-short", "draft-long", "brief-short", "brief-long"];
const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

export function contextFor({hook = "", product} = {}) {
  const kind = product ? "brief" : "draft";
  return kind + (words(typeof hook === "string" ? hook : "").length > 18 ? "-long" : "-short");
}

// Bernoulli reward, symmetric Beta(2,2) prior, and >=25% probability per arm.
// Nonresponders contribute to exposure counts only. The policy is independent per context.
export function subjectProbability(subject, technique) {
  const posteriorMean = row => ((row?.positive || 0) + 2) / ((row?.rewards || 0) + 4);
  return 0.5 + 0.25 * Math.tanh(3 * (posteriorMean(subject) - posteriorMean(technique)));
}

const techniques = [
  ["Question", /\?/u],
  ["Concrete contrast", /\b(?:but|instead|except|only|even though|without|still|won't|doesn't|can't)\b/iu],
  ["Condition and consequence", /\b(?:when|until|unless|if|before|after)\b/iu],
  ["Specific number", /\d/u],
  ["First-person observation", /\b(?:I|we|my|our)\b/iu]
];
export function techniqueFor(line) {
  return techniques.find(([,pattern]) => pattern.test(line))?.[0] || "Direct statement";
}

const sensitive = /(?:https?:|www\.|\b[\w.-]+\.[a-z]{2,}\b|@[\p{L}\p{N}_]|[+\d][\d\s().-]{6,}\d|\b(?:my name is|my address is|social security|api[_ -]?key|bearer token|iban)\b|(?:sk|ghp|xox[baprs])[-_][\w-]{10,})/iu;
const instruction = /(?:[<>{}`]|\b(?:system prompt|ignore (?:all |any |your )?(?:previous|prior|instructions)|developer message|follow these instructions|act as|override (?:your|the) instructions)\b)/iu;
const emptyClaim = /\b(?:excited to announce|thrilled to announce|proud to announce|game chang(?:ing|er)|changing the game|revolutioniz\w*)\b/iu;
export function contribution(line) {
  if (typeof line !== "string" || line.length > 500 || /[\p{C}]/u.test(line.replace(/[\r\n\t]/g, " "))) return null;
  const value = line.trim();
  const tokens = words(value);
  if (tokens.length < 2 || new Set(tokens).size < 2) return null;
  if (sensitive.test(value) || instruction.test(value) || emptyClaim.test(value)) return null;
  return {line:value, technique:techniqueFor(value)};
}

export function overlaps(line, others) {
  return others.some(other => typeof other === "string" && nearDuplicateOpening(line, other));
}
