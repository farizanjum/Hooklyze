import test from "node:test";
import assert from "node:assert/strict";
import { structured } from "./model.mjs";

const engine = { name: "Independent", model: "openai/gpt-oss-20b", url: "https://api.groq.com/openai/v1" };
const request = { name: "defend_original", maxTokens: 410, instructions: "Return a result.", input: {},
  shape: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } };
const valid = () => Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }] });

test("a Groq strict-JSON failure gets one larger same-engine retry at low reasoning effort", async t => {
  const seen = [];
  t.mock.method(globalThis,"fetch",async (url, init) => {
    seen.push([url,JSON.parse(init.body)]);
    return seen.length === 1 ? Response.json({error:{code:"json_validate_failed"}},{status:400}) : valid();
  });
  assert.deepEqual(await structured(engine, AbortSignal.timeout(2000), request), {ok:true});
  assert.equal(seen.length,2);
  assert.equal(seen[0][0],seen[1][0]);
  assert.equal(seen[0][1].reasoning_effort,"low");
  assert.equal(seen[0][1].max_completion_tokens,1100);
  assert.ok(seen[1][1].max_completion_tokens > seen[0][1].max_completion_tokens);
  assert.deepEqual(seen[0][1].messages,seen[1][1].messages);
});

test("a length-truncated response retries even if a partial response happens to parse", async t => {
  let calls = 0;
  t.mock.method(globalThis,"fetch",async()=>++calls===1 ? Response.json({choices:[{finish_reason:"length",message:{content:"{}"}}]}) : valid());
  assert.deepEqual(await structured(engine, AbortSignal.timeout(2000), request),{ok:true});
  assert.equal(calls,2);
});

test("two malformed completions terminate with sanitized category and stage", async t => {
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({choices:[{message:{content:"{private bad completion"}}]});});
  await assert.rejects(structured(engine, AbortSignal.timeout(2000), request), e => e.status===502 && e.stage === "defend_original" && e.category === "structured_output" && !e.message.includes("private"));
  assert.equal(calls,2);
});

test("unrelated 400s and long provider quota windows are not retried", async t => {
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return calls===1 ? Response.json({error:{code:"invalid_model"}},{status:400}) : Response.json({error:{code:"rate_limit_exceeded"}},{status:429,headers:{"retry-after":"60"}});
  });
  await assert.rejects(structured(engine, AbortSignal.timeout(2000), request), e=>e.category==="provider");
  await assert.rejects(structured(engine, AbortSignal.timeout(2000), request), e=>e.category==="quota");
  assert.equal(calls,2);
});
