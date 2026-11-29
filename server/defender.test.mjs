import test from "node:test";
import assert from "node:assert/strict";
import { copiesSource, defendOriginal, pointerOnly } from "./defender.mjs";
import { familyOf, independentProvider, localEngine } from "./model.mjs";
import { generateReview } from "./reviewer.mjs";

test("six consecutive source words are blocked even when the surrounding sentences differ", () => {
  const facts = ["The service can detect duplicate purchase orders before the next invoice goes out."];
  assert.equal(copiesSource("Watch us detect duplicate purchase orders before the truck leaves.", "Watch us check the order.", facts), true);
  assert.equal(copiesSource("Look for duplicate purchase orders on this invoice.", "Watch us check the order.", facts), false);
  assert.equal(copiesSource("Detect duplicate purchase orders before the truck leaves.", "Detect duplicate purchase orders before the warehouse closes.", facts), false);
  assert.equal(copiesSource("The pencil is completely free.", "Introducing our solution.", ["The pencil is completely free."]), true);
});

test("local inference never sends a user's draft to an external alternative-family service", () => {
  assert.equal(familyOf(localEngine), "Qwen");
  assert.equal(independentProvider(localEngine), null);
});

test("a failed first grading request yields no invented grades or fabricated model decisions", async t => {
  t.mock.method(globalThis,"fetch",async()=>new Response("",{status:503}));
  const result = await generateReview("keep  my punctuation?!", [], AbortSignal.timeout(1000),
    { name: "Test Qwen", url: "https://fixture.invalid", model: "qwen/test" }, null, { retrieveEvidence: () => [] });
  assert.equal(result.reviewStatus,"deferred");
  assert.equal(result.revision,"keep  my punctuation?!");
  assert.deepEqual(result.scores,[]);
  assert.deepEqual(result.referencesUsed,[]);
  assert.deepEqual(result.referenceExposureIds,[]);
});

const independent = { name: "Independent fixture", model: "openai/gpt-oss-120b", url: "https://fixture.invalid" };
const response = (t, decision, verify = () => {}) => t.mock.method(globalThis,"fetch",async (_url, request) => {
  const raw = JSON.parse(request.body);
  verify(JSON.parse(raw.messages[1].content));
  return Response.json({choices:[{message:{content:JSON.stringify({problem:"none", scale:"none", quote:"", question:"", referencedIds:[], ...decision})}}]});
});

test("the second editor never receives source copy, product-bearing IDs, archive examples, or the first editor's opinion", async t => {
  const line = "Look what turned up in my coat.";
  const refs = [{id:"secret-product-brand", opening:"Someone else's copyrighted hook.", note:"Archive fact about a bank.", pattern:"Another bank secret", techniqueLabels:["Comic reversal","secret malicious category"], techniqueCue:"A classified banking fact.",techniqueCaveat:"More identifying archive copy.", recommendedExample:false}];
  response(t,{verdict:"keep",why:"The pocket sets up a small mystery.",referencedIds:["T1","fake"]}, input=>{
    assert.deepEqual(Object.keys(input).sort(),["firstShot","spokenOpening","techniques"]);
    assert.equal(input.spokenOpening,line);
    assert.equal(input.firstShot,"A stage pass falls out.");
    assert.deepEqual(input.techniques.map(t=>[t.id,t.techniques[0].label,t.recommended]),[["T1","Comic reversal",false]]);
    assert.doesNotMatch(JSON.stringify(input),/secret|bank|copyrighted|classified|first grader/i);
  });
  const result = await defendOriginal(line,"A stage pass falls out.",{problem:"none",why:"First grader privately expected a bank deal."},refs,independent,AbortSignal.timeout(1000));
  assert.deepEqual(result.referencedIds,["secret-product-brand"]);
  assert.deepEqual(result.exposureIds,["secret-product-brand"]);
});

test("a bare direction asks across phrasings, even if the defender thought it already worked", async t => {
  response(t,{verdict:"keep",why:"The attention cue is short."});
  for(const hook of ["Take a closer look at that.", "Now check this out!", "Listen to it.", "Right over there."]) {
    assert.equal(pointerOnly(hook),true);
    const actual=await defendOriginal(hook,"",{problem:"none"},[],independent,AbortSignal.timeout(1000));
    assert.equal(actual.verdict,"ask");
    assert.match(actual.question,/first shot/);
  }
  assert.equal(pointerOnly("That bus left without us."),false);
});

test("a request to show proof does not suspend a complete verbal contrast", async t => {
  response(t,{verdict:"ask",why:"Show the evidence.",question:"What do we see proving their sizes?"});
  const result=await defendOriginal("The sofa fits the room. It doesn’t fit the stairs.","",{problem:"none"},[],independent,AbortSignal.timeout(1000),"specific contrast or question");
  assert.equal(result.verdict,"keep");
  assert.equal(result.question,"");
});

test("independent challenges target a verified common span and retain the smaller phrase scope", async t => {
  const hook="At last, a kinder way to handle the growing pile.";
  response(t,{verdict:"challenge",problem:"empty announcement",scale:"none",why:"What actually gets kinder?",quote:hook});
  const judgment=await defendOriginal(hook,"",{problem:"vague claim",quote:"a kinder way"},[],independent,AbortSignal.timeout(1000));
  assert.equal(judgment.verdict,"challenge");
  assert.equal(judgment.scale,"phrase");
  assert.equal(judgment.quote,"a kinder way");
});
