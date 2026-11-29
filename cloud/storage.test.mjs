import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

test("Cloudflare SQLite maintains retrieval, consent, rewards and quotas across service instances", async t => {
  const script = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL("../", import.meta.url)),
      contents: `
        import { DurableObject } from "cloudflare:workers";
        import { createStorage } from "./cloud/storage.mjs";

        export class TestStore extends DurableObject {
          async fetch(request) {
            const storage = createStorage(this.ctx);
            const { operation, token, sharing } = await request.json();
            try {
              if (operation === "issue") {
                const hook = "A flamingo just ordered my oatmeal.";
                const product = { description: "Sort receipts for your lunch orders." };
                const references = storage.references({ hook, product });
                const films = references.retrieveEvidence({ hook, product, diagnosis: { problem: "vague claim" } });
                const review = { reviewedHook: hook, revision: hook, decision: "keep", reviewStatus: "keep",
                  scores: [3, 2, 3, 4, 4, 4], referenceExposureIds: films.map(f => f.id) };
                return Response.json({ count: films.length, token: storage.issue(review, references.assignment) });
              }
              if (operation === "vote") return Response.json(storage.record({
                token, consent: true, shareExample: sharing === true, choice: "good", reason: "voice",
              }));
              if (operation === "quota") {
                storage.reserve("anonymous-test-client", "site");
                return Response.json({ ok: true });
              }
              return Response.json(storage.stats());
            } catch (error) {
              return Response.json({ error: error.message }, { status: error.status || 500 });
            }
          }
        }
        export default { fetch(request, env) { return env.DB.getByName("sample").fetch(request); } };
      `,
    },
    bundle: true, format: "esm", platform: "neutral", target: "es2022", write: false,
    external: ["node:*", "cloudflare:*"],
  });
  const worker = "storage-test";
  const mf = new Miniflare({
    host: "127.0.0.1", workers: [{ config: {
      name: worker, compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"],
      manifest: { mainModule: "worker.mjs", modules: { "worker.mjs": { type: "esm", contents: script.outputFiles[0].text } } },
      env: { DB: { type: "durable-object", worker, exportName: "TestStore" } },
      exports: { TestStore: { type: "durable-object", storage: "sqlite" } },
    } }],
  });
  t.after(() => mf.dispose());

  async function call(operation, fields = {}, expected = 200) {
    const response = await mf.dispatchFetch("https://hooklyze.test/", {
      method: "POST", body: JSON.stringify({ operation, ...fields }),
    });
    const body = await response.json();
    assert.equal(response.status, expected, body.error);
    return body;
  }

  const receipt = await call("issue");
  assert.ok(receipt.count > 0);
  assert.equal((await call("vote", { token: receipt.token })).recorded, true);
  await call("vote", { token: receipt.token }, 409);
  const stats = await call("stats");
  assert.equal(stats.examples, 0);
  assert.equal(stats.positiveRewards, 1);
  assert.equal(stats.reasons[0].reason, "voice");

  const next = await call("issue");
  assert.equal((await call("vote", { token: next.token, sharing: true })).exampleStatus, "added");
  for (let i = 0; i < 8; i++) await call("quota");
  await call("quota", {}, 429);
});
