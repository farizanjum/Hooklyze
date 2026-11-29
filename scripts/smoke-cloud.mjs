import assert from "node:assert/strict";

// Only read public data and check validation. Never invoke website or model inference.
const base = new URL(process.argv[2]);
if (base.protocol !== "https:") throw Error("Pass the HTTPS production origin.");
const request = (path, init) => fetch(new URL(path, base), { signal: AbortSignal.timeout(25_000), ...init });

const home = await request("/");
assert.equal(home.status, 200);
const page = await home.text();
assert.match(page, /<title>Hooklyze/);
assert.match(page, /name="description"/);
assert.match(page, /property="og:image" content="https:\/\/hooklyzer\.fariz\.tech\/og\.png"/);
assert.match(home.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
const preview = await request("/og.png", { method: "HEAD" });
assert.equal(preview.status, 200);
assert.match(preview.headers.get("content-type") || "", /^image\/png\b/);
const index = await request("/api/films");
assert.equal(index.status, 200);
const films = await index.json();
assert.ok(Array.isArray(films) && films.length >= 1000);
const detail = await request("/api/films/" + encodeURIComponent(films[0].id));
assert.equal(detail.status, 200);
assert.equal((await detail.json()).id, films[0].id);
const health = await request("/api/status");
assert.equal(health.status, 200);
assert.equal((await health.json()).connected, true, "Model provider readiness failed");
assert.equal((await request("/api/learning")).status, 404);
assert.equal((await request("/learning")).status, 404);
const invalid = await request("/api/review", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ hook: "cdvbvfv" }) });
assert.equal(invalid.status, 400);
console.log("Homepage, security headers, " + films.length + " films, model readiness, access control and hook validation passed.");
