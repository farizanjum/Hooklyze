// A tiny independent calibration set for prompt changes. These ranges are editorial expectations.
import { readFileSync } from "node:fs";
import { generateReview, provider, status } from "./reviewer.mjs";

const fixtures = [
  { line: "Introducing the future of seamless innovation.", dimension: 2, range: [1, 2], why: "Adjectives alone give a viewer little they can check." },
  { line: "Three nurses spent Sunday retyping the same discharge note.", dimension: 2, range: [4, 5], why: "The count, people, day and repeated task make a concrete scene." },
  { line: "The café sold out by noon. So why was the cash drawer empty?", dimension: 3, range: [4, 5], why: "The missing cash poses a specific question the next shot could answer." },
];

if (provider().name !== "Local Qwen3") throw new Error("Run this local calibration with OPENAI_API_KEY unset.");
if (!(await status()).connected) throw new Error("Start the local reviewer before running calibration.");
const library = JSON.parse(readFileSync(new URL("../data/hooks.json", import.meta.url), "utf8"));
let passed = 0;
for (const { line, dimension, range, why } of fixtures) {
  const result = await generateReview(line, library, new AbortController().signal);
  const observed = result.scores[dimension];
  const fits = observed >= range[0] && observed <= range[1];
  passed += Number(fits);
  console.log(JSON.stringify({ line, expectation: why, expectedRange: range, observed, rationale: result.reasons[dimension], fits }));
}
console.log(passed + " of " + fixtures.length + " calibration ranges matched.");
if (passed !== fixtures.length) process.exitCode = 1;
