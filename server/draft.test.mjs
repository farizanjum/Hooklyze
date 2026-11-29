import test from "node:test";
import assert from "node:assert/strict";
import { generateReview } from "./reviewer.mjs";
import { productFacts } from "./product.mjs";

// The relevant fields from the homepage reader, including its competing workflows headline.
const hook = "your ai agent is dumb at marketing";
const product = {
  description: "The unified home for open-source agent skills designed for founders who hate marketing.",
  evidence: [
    "A collection of high-performance agent skills and CLI utilities to help you build autonomous workflows with precision.",
    "The unified home for open-source agent skills built for founders who hate marketing.",
    "SKILLS FOR FOUNDERSWHO HATE MARKETING", "Works everywhere you do", "Popular Agent Skills",
  ],
};
const films = [
  { id: "one", company: "A", pattern: "Problem-first", line: "That invoice is overdue." },
  { id: "two", company: "B", pattern: "Question", line: "Can a drone deliver lunch?" },
];
const dimensions = ["clarity", "stakes", "specificity", "curiosity", "pattern", "payoff"];
const engine = { name: "Fixture", url: "https://fixture.invalid", model: "qwen/fixture" };

function review(t, opening, options = {}) {
  const draft = options.hook ?? hook;
  const stages = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = JSON.parse(init.body);
    const input = JSON.parse(body.messages[1].content);
    const stage = body.response_format.json_schema.name;
    stages.push(stage);
    const isWriter = stage === "product_opening";
    if (stage === "defend_original") {
      assert.deepEqual(Object.keys(input).sort(), ["firstShot", "spokenOpening", "techniques"]);
      assert.equal(input.spokenOpening,draft);
      assert.equal(input.firstShot,options.visualContext || null);
      assert.ok(input.techniques.every(t => /^T[1-9]$/.test(t.id)));
      assert.ok(!JSON.stringify(input.techniques).includes(films[0].line));
      const verdict = options.defend || "challenge";
      const value = { verdict, problem: options.matchedDefect === false ? "repetition" : options.independentProblem || "vague claim",
        why: options.independentWhy || "The listener has a claim but no specific example.", quote: options.defenderQuote || draft,
        scale: options.scale || "rewrite", question: options.question || "", referencedIds: options.cited || [] };
      return Response.json({choices:[{message:{content:JSON.stringify(value)}}]});
    }
    if (stage === "blind_pair") {
      assert.deepEqual(Object.keys(input).sort(),["A","B","editingIssue","productFacts","visualContext"]);
      const order = stages.filter(s => s === "blind_pair").length;
      assert.equal(order === 1 ? input.A : input.B,draft);
      const wins = options.winner !== "original";
      if (options.judgeOutage && order === 2) return new Response("",{status:503});
      const vote = {winner: options.votes?.[order - 1] || (wins ? (order === 1 ? "B" : "A") : (order === 1 ? "A" : "B")), grounded: options.grounded ?? true, faithful: options.preserves ?? true, material: true, addressesIssue: options.fixes ?? true, why: options.comparisonWhy || "The subject line gives the listener something to test."};
      return Response.json({choices:[{message:{content:JSON.stringify(vote)}}]});
    }
    if (isWriter) {
      assert.ok(input.techniqueReferences.some(ref => ref.opening === films[0].line));
      assert.ok(!Object.values(input.facts).includes(films[0].line));
    } else if (stage === "line_grade") {
      assert.deepEqual(input, { lineToScore: draft || opening });
      assert.ok(!JSON.stringify(body.messages).includes("Human Tone"));
    } else if (stage !== "context_check") {
      assert.equal(stage, "opening_audit");
      assert.ok(!Object.hasOwn(body.response_format.json_schema.schema.properties, "stakes"));
    }
    const challengeMode = body.response_format.json_schema.schema.properties.audienceChallenge;
    const supplied = Array.isArray(opening) ? opening[Math.min(stages.filter(s=>s==="product_opening").length-1, opening.length-1)] : opening;
    const output = stage === "context_check" ? options.contextCheck : isWriter ? { [challengeMode ? "audienceChallenge" : body.response_format.json_schema.schema.properties.replacement ? "replacement" : "opening"]: supplied, firstFact: options.fact || "DRAFT", secondFact: options.fact || "F1" } : stage === "opening_audit" ? {
      allClaimsSupported: true, completeProductThought: true, preservesDraftIntent: options.preserves ?? true,
      winner: options.winner ?? "proposed", fixesDiagnosedIssue: options.fixes ?? true, comparisonWhy: options.comparisonWhy || "Asking about the subject line gives the viewer a concrete test.",
    } : {
      ...Object.fromEntries(dimensions.map(key => [key, { score: 3, reason: "Fixture grade for " + key }])),
      ...options.grade, editChoice: "keep", nextBeat: "proof", missingDetail: "action",
      observation: "Fixture observation.", coaching: "Demonstrate the problem.",
      productClaim: options.claim || "",
      editorialDecision: options.editorialDecision || { problem: "vague claim", quote: draft || opening, why: "The verdict leaves out the task that went wrong." },
    };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  const refs = options.references || films;
  return generateReview(draft, films, AbortSignal.timeout(2000), engine, options.product === undefined ? product : options.product, { retrieveEvidence: () => refs, defenderEngine: options.independent === false ? null : { name:"Independent", model:"openai/gpt-oss-20b", url:"https://fixture.invalid" }, visualContext: options.visualContext || "" }).then(result => {
    assert.equal(stages.filter(name => name === "line_grade").length, 1);
    if (options.stages) {
      const legacy = stages.filter(s => !["defend_original","blind_pair"].includes(s));
      const expected = draft ? options.stages.filter(s => s !== "opening_audit") : options.stages;
      assert.deepEqual([...new Set(legacy)],[...new Set(expected)]);
    }
    if (result.reviewStatus === "edit") assert.equal(stages.filter(s=>s==="blind_pair").length,2);
    assert.equal(new Set(result.matchedIds).size, refs.filter(r=>!r.id.startsWith("community:")).length);
    assert.ok(result.matchedIds.every(id => refs.some(f => f.id === id)));
    return result;
  });
}

test("a truthful but off-topic homepage headline cannot replace a blunt submitted hook, even with model approval", async t => {
  const result = await review(t, "How can you build autonomous workflows with precision?", { fact: "F2" });
  assert.equal(result.revisionSource, "draft");
  assert.equal(result.editKind, "keep");
  assert.equal(result.revision, hook);
  assert.deepEqual(result.sourceFacts, []);
});

test("a revision keeping the actor and topic cannot reverse the original judgment", async t => {
  const result = await review(t, "Your AI agent is fantastic at marketing.");
  assert.equal(result.revisionSource, "draft");
});

test("the independent audit can reject drift even when several source words overlap", async t => {
  const result = await review(t, "Ask the marketing agent to compress your hard drive.", { preserves: false });
  assert.equal(result.revisionSource, "draft");
});

test("a vague jab gains a concrete task the audience can try, without predicting the outcome", async t => {
  const line = "Ask it to write the subject line for your next launch email.";
  const result = await review(t, line);
  assert.equal(result.editKind, "rewrite");
  assert.equal(result.revision, "Your AI agent is dumb at marketing. " + line);
  assert.deepEqual(result.sourceFacts, [product.description]);
});

test("preserves the concrete test when the writer repeats the submitted line before it", async t => {
  const result = await review(t, "Your AI agent is dumb at marketing. Give it your launch email and ask which subject line you'd open.");
  assert.equal(result.revision, "Your AI agent is dumb at marketing. Give it your launch email and ask which subject line you'd open.");
  assert.equal(result.editKind, "rewrite");
});

test("a scheduling critique uses a relevant task ahead of an unrelated benchmark", async t => {
  const source = "Teams can schedule an on-call handoff from a night nurse to the day team.";
  const schedule = { description: "A staff planner for hospitals.", evidence: ["CPU benchmarks have doubled.", source] };
  const draft = "Our scheduling bot is awful at handoffs.";
  const task = "Give it the night rota and ask who takes over at sunrise.";
  assert.deepEqual(productFacts(schedule, draft), [schedule.description, source, schedule.evidence[0]]);
  const result = await review(t, task, { hook: draft, product: schedule, fact: "F2" });
  assert.equal(result.revision, draft + " " + task);
  assert.deepEqual(result.sourceFacts, [source]);
});

test("an unearned result is never issued as a viewer challenge", async t => {
  const result = await review(t, "Watch it fail at drafting your next headline.");
  assert.equal(result.editKind, "keep");
});

test("a model echo falls back to the author’s wording and claims no website source", async t => {
  const result = await review(t, hook);
  assert.equal(result.revisionSource, "draft");
  assert.deepEqual(result.sourceFacts, []);
});

test("a product-aware rewrite must preserve the draft's numeric details and ordinal", async t => {
  const result = await review(t, "Our customer fired us after launch.", { hook: "Our first customer fired us after two days." });
  assert.equal(result.revision, "Our first customer fired us after two days.");
});

test("the grade sees only the original; an invented payoff, unspoken financial cost and page facts cannot earn credit", async t => {
  const task = "Ask it to mark the stiffest sentence on your landing page.";
  const result = await review(t, task, {
    product: { description: "Human Tone helps founders give a launch email a human voice." },
    grade: {
      stakes: { score: 4, reason: "Ignored emails mean lost revenue.", quotedEvidence: "dumb at marketing", level: "implied" },
      payoff: { score: 4, reason: "Sets up Human Tone.", quotedEvidence: "Human Tone", level: "stated" },
    },
  });
  assert.equal(result.reviewedHook, hook);
  assert.equal(result.scores[1], 2);
  assert.equal(result.scores[5], 1);
  assert.doesNotMatch(result.reasons.join(" "), /Human Tone|email|revenue/i);
});

test("with no submitted line, the grade sees the final generated opening alone", async t => {
  const line = "The night shift ends. Who picks up the unfinished tasks?";
  const result = await review(t, line, { hook: "", fact: "F1", product: { description: "ShiftNote lets nurses hand off unfinished tasks to their morning team." } });
  assert.equal(result.generation, true);
  assert.equal(result.reviewedHook, line);
});

test("a clear spoken consequence still receives earned credit without a product context", async t => {
  const draft = "Our customer cancelled. That cost us the contract.";
  const result = await review(t, "", { hook: draft, product: null, grade: { stakes: { score: 5, reason: "The contract is what they lost.", quotedEvidence: "cost us the contract", level: "stated" } } });
  assert.equal(result.scores[1], 5);
  assert.match(result.reasons[1], /contract/);
});

test("a strong low-payoff opening is kept byte for byte and skips writing and comparison", async t => {
  const draft = "my first customer fired me  after two days";
  const why = "The two-day firing makes me want to hear what happened.";
  const result = await review(t, "Watch our latest software streamline retention.", {
    hook: draft, defend: "keep", independentWhy: why, editorialDecision: { problem: "none", quote: "fired me  after two days", why },
    stages: ["line_grade"],
  });
  assert.equal(result.decision, "keep");
  assert.equal(result.decisionReason, why);
  assert.equal(result.revision, draft);
  assert.equal(result.scores[5], 1);
});

test("an equally good edit leaves the exact original in place, even when faithful", async t => {
  const why = "The added test repeats the same accusation.";
  const result = await review(t, "Ask it to write the subject line of your launch email.", { winner: "original", comparisonWhy: why, stages: ["line_grade", "product_opening", "opening_audit"] });
  assert.equal(result.decision, "keep");
  assert.match(result.decisionReason, /both readings/);
  assert.equal(result.revision, hook);
});

test("an otherwise stronger alternative must fix the diagnosed issue", async t => {
  const result = await review(t, "Ask it to draft an email headline.", { fixes: false });
  assert.equal(result.decision, "keep");
  assert.equal(result.revision, hook);
});

test("an ungrounded initial diagnosis cannot trigger the writer", async t => {
  const result = await review(t, "", { editorialDecision: { problem: "vague claim", quote: "freshly baked", why: "The adjective is shaky." }, stages: ["line_grade"] });
  assert.equal(result.decision, "keep");
  assert.equal(result.revision, hook);
});

test("an empty announcement can be replaced with a grounded action after comparison", async t => {
  const draft = "We are excited to announce our innovative new solution.";
  const fact = "ShiftNote lets night nurses hand off unfinished tasks to the morning team.";
  const alternative = "What happens to a night nurse’s unfinished tasks at shift change?";
  const result = await review(t, alternative, {
    hook: draft, product: { description: fact }, fact: "F1",
    editorialDecision: { problem: "empty announcement", quote: "innovative new solution", why: "The listener has nothing to picture." },
    comparisonWhy: "The handoff question gives the viewer a patient-care task to picture.",
    stages: ["line_grade", "product_opening", "opening_audit"],
  });
  assert.equal(result.decision, "rewrite");
  assert.equal(result.revision, alternative);
});

test("a verified product contradiction is flagged before proposing a change", async t => {
  const draft = "Every file stays on your laptop. Even ours.";
  const fact = "Every file is sent to the hosted server for processing.";
  const claim = "Every file stays on your laptop.";
  const result = await review(t, "Every file goes to our server for processing. Even ours.", {
    hook: draft, product: { description: fact }, claim, fact: "F1",
    editorialDecision: { problem: "none", quote: "Even ours.", why: "The last two words make the promise personal." },
    contextCheck: { conflict: true, fact, why: "You say the file stays local, while the description says it goes to a server." },
    stages: ["line_grade", "context_check"],
  });
  assert.equal(result.reviewStatus, "flag");
  assert.equal(result.revision, draft);
  assert.equal(result.contextConflict.fact, fact);
  assert.equal(result.scores[1], 1);
});

test("missing corroboration cannot override a strong hook or require archive matches", async t => {
  const draft = "Our first customer was an ER nurse.";
  const fact = "CareNote serves hospital staff.";
  const result = await review(t, "", {
    hook: draft, product: { description: fact }, claim: "Our first customer was an ER nurse.", references: [],
    editorialDecision: { problem: "none", quote: draft, why: "I want to hear what that nurse needed." },
    contextCheck: { conflict: true, fact: "CareNote is only for doctors.", why: "Invented exclusion." },
    stages: ["line_grade", "context_check"],
  });
  assert.equal(result.decision, "keep");
  assert.equal(result.revision, draft);
  assert.equal(result.contextConflict, undefined);
  assert.deepEqual(result.matchedIds, []);
});

test("a spoken preamble is cut without changing the remaining actors, amounts or punctuation", async t => {
  const draft = "We’re delighted to share that our dentist found two fractures in one X-ray.";
  const result = await review(t, "", {
    hook: draft, independentProblem: "empty announcement", defenderQuote: "delighted to share", editorialDecision: { problem: "none", quote: "two fractures", why: "I want to see the X-ray." },
    stages: ["line_grade"],
  });
  assert.equal(result.revision, "Our dentist found two fractures in one X-ray.");
  assert.equal(result.decision, "rewrite");
  assert.equal(result.editKind, "cut");
});

test("a weak self-congratulatory claim can use a complete product fact even when the writer echoes the draft", async t => {
  const draft = "We’re proud to be transforming how cafés handle food waste.";
  const fact = "Café managers can scan a tray before tossing unsold pastries.";
  const spoken = "About to toss the pastries? Scan the tray first.";
  const result = await review(t, [draft,spoken], {
    hook: draft, product: { description: "Café managers can use a food waste tool with their existing setup.", evidence: [fact] },
    grade: { specificity: { score: 1, reason: "No actual action." }, curiosity: { score: 2, reason: "The change is vague." } },
    editorialDecision: { problem: "none", quote: "food waste", why: "I want to see how it works." },
    stages: ["line_grade", "product_opening", "opening_audit"],
  });
  assert.equal(result.revision, spoken);
  assert.deepEqual(result.sourceFacts, [fact]);
});

test("an abstract benefit without marketing buzzwords can earn a grounded replacement", async t => {
  const draft = "Fitting rehearsals around the rest of your life can feel effortless.";
  const fact = "The calendar flags a rehearsal when a musician is already booked.";
  const spoken = "Can your drummer actually make this rehearsal? The calendar flags the clash.";
  const result = await review(t, [draft,spoken], {
    hook: draft, product: { description: fact },
    grade: { specificity: { score: 2, reason: "We know the topic without seeing what becomes easier." }, openingMove: "general benefit promise", moveQuote: "can feel effortless" },
    editorialDecision: { problem: "none", quote: "rehearsals", why: "How does it work?" },
    stages: ["line_grade", "product_opening", "opening_audit"],
  });
  assert.equal(result.decision, "rewrite");
  assert.equal(result.revision, spoken);
});

test("a promise can use a verifiable source action outside the canned action vocabulary", async t => {
  const draft = "Get peace of mind about your next firing.";
  const fact = "The kiln chirps when the glaze reaches its target temperature.";
  const spoken = "Hear the kiln chirp? Your glaze hit its target temperature.";
  const result = await review(t, [draft,spoken], {
    hook: draft, product: { description: fact },
    grade: { specificity: { score: 1, reason: "The claimed reassurance has no scene." }, openingMove: "general benefit promise", moveQuote: "peace of mind" },
    editorialDecision: { problem: "none", quote: "peace of mind", why: "I want the demonstration." },
    stages: ["line_grade", "product_opening", "opening_audit"],
  });
  assert.equal(result.revision, spoken);
});

test("a pointed opinion remains an exact keep even if its specificity grade is low", async t => {
  const draft = "your mood board has commitment issues";
  const result = await review(t, "", { hook: draft, product: { description: "Designers can sort fabric swatches by finish before a client visit." },
    grade: { specificity: { score: 2, reason: "We have not seen the board." }, openingMove: "pointed opinion", moveQuote: "" },
    editorialDecision: { problem: "none", quote: draft, why: "I want to see that board." }, stages: ["line_grade"],
  });
  assert.equal(result.revision, draft);
  assert.equal(result.decision, "keep");
});

test("a dangling visual cue asks about the actual opening shot and preserves the words", async t => {
  const draft = "look at that";
  const result = await review(t, "", { hook: draft, defend: "ask", question: "What do we see when you say that?", stages: ["line_grade"] });
  assert.equal(result.reviewStatus, "ask");
  assert.equal(result.revision, draft);
  assert.match(result.question, /first shot/);
  assert.equal(result.comparison, null);
});

test("receiving a concrete first shot can resolve a deictic opener without an edit", async t => {
  const draft = "look at that";
  const result = await review(t, "", { hook: draft, visualContext: "The duplicate tracking numbers flash on screen.", defend: "keep", stages: ["line_grade"] });
  assert.equal(result.reviewStatus, "keep");
  assert.equal(result.revision, draft);
});

test("a position-biased judge cannot approve an edit after the reversal", async t => {
  const result = await review(t, "Give it your launch email and ask it to rewrite the subject.", { votes: ["B","B"] });
  assert.equal(result.revision, hook);
  assert.equal(result.comparison.consistent, false);
  assert.equal(result.comparison.accepted, false);
});

test("an unavailable second vote preserves the submitted line and its actual grade", async t => {
  const result = await review(t, "Give it your launch email and ask it to rewrite the subject.", { judgeOutage: true });
  assert.equal(result.reviewStatus, "deferred");
  assert.equal(result.revision, hook);
  assert.equal(result.scores.length, 6);
  assert.equal(result.comparison, null);
});

test("a missing independent family never silently approves a rewrite or reports a completed jury", async t => {
  const result = await review(t, "", { independent: false, stages: ["line_grade"] });
  assert.equal(result.reviewStatus, "deferred");
  assert.equal(result.revision, hook);
  assert.equal(result.defense, null);
});

test("a defender who disputes the diagnosed wording blocks a rewrite", async t => {
  const result = await review(t, "", { matchedDefect: false, stages: ["line_grade"] });
  assert.equal(result.reviewStatus, "keep");
  assert.equal(result.revision, hook);
  assert.match(result.decisionReason, /same change/);
});

test("a local phrase substitution cannot replace words outside its diagnosed span", async t => {
  const draft = "We flag something odd in your invoice.";
  const fact = "The tool flags duplicate charges in invoices.";
  const result = await review(t, "duplicate charges", { hook: draft, product: { description: fact }, scale: "phrase", independentProblem: "unclear reference", defenderQuote: "something odd",
    editorialDecision: { problem: "unclear reference", quote: "something odd", why: "Which invoice issue gets flagged?" },
  });
  assert.equal(result.reviewStatus, "edit");
  assert.equal(result.editScale, "phrase");
  assert.equal(result.revision, "We flag duplicate charges in your invoice.");
});

test("a fluent but unsupported proposed claim cannot win by mere consistency", async t => {
  const result = await review(t, "Give it a brand brief and ask it to automate your next campaign.", { grounded: false });
  assert.equal(result.revision, hook);
  assert.equal(result.comparison.accepted, false);
});

test("successful defender exposure is independent from citations and community items are never film IDs", async t => {
  const community = { id: "community:123", line: "Who took my invoice?", pattern: "Question" };
  const result = await review(t, "", { defend: "keep", references: [films[0],community], cited: ["T2","invented"], stages: ["line_grade"] });
  assert.deepEqual(result.referenceExposureIds, [films[0].id,community.id]);
  assert.deepEqual(result.referencesUsed, [community.id]);
  assert.deepEqual(result.matchedIds, [films[0].id]);
});
