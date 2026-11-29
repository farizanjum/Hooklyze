import { DurableObject } from "cloudflare:workers";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { reviewWithEngine } from "../server/review-core.mjs";
import { reviewInput } from "../server/review-input.mjs";
import { independentProvider, localEngine, provider, ReviewError, status } from "../server/model.mjs";
import { publicSiteURL, reviewEvidence } from "../server/website-reader.mjs";
import { createStorage, FeedbackError } from "./storage.mjs";
import { readPublicSite, previewFavicon } from "./website.mjs";

const operationalRoutes = new Set(["/api/review", "/api/site", "/api/feedback", "/api/status", "/api/learning"]);
const maxBodyBytes = 20_000;
const json = (body, status = 200, extra = {}) => Response.json(body, { status, headers: {
  "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra,
} });
const unavailable = () => json({ error: "Endpoint unavailable." }, 404);
const wrongMethod = allow => json({ error: "That method isn't available here." }, 405, { Allow: allow });
const pageHeaders = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' https:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

async function readJSON(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    throw new ReviewError(415, "Send your hook as JSON.");
  const tooLong = () => new ReviewError(413, "That request is too long. Shorten the product description.");
  if (Number(request.headers.get("content-length")) > maxBodyBytes) throw tooLong();
  const reader = request.body?.getReader();
  const chunks = [];
  let bytes = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBodyBytes) {
        await reader.cancel();
        throw tooLong();
      }
      chunks.push(value);
    }
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8")); }
  catch { throw new ReviewError(400, "We couldn't read that draft. Try sending it again."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ReviewError(400, "Send a JSON object.");
  return body;
}

function adminAllowed(request, secret) {
  const supplied = /^Bearer ([^\s]+)$/i.exec(request.headers.get("Authorization") || "")?.[1];
  const digest = value => createHash("sha256").update(value).digest();
  return supplied && timingSafeEqual(digest(secret), digest(supplied));
}

export class HooklyzeStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = createStorage(ctx);
    this.engine = provider(env);
    this.judge = independentProvider(this.engine, env);
    this.inFlight = { review: 0, site: 0, favicon: 0 };
  }

  async connectionStatus() {
    if (this.health?.until > Date.now()) return this.health.value;
    if (this.engine === localEngine) return { connected: false, provider: "Unconfigured" };
    // A simultaneous burst from page loads triggers only one provider probe.
    if (this.probing) return this.health?.value || { connected: Boolean(this.engine.token), provider: this.engine.name };
    this.probing = true;
    try {
      const value = await status(this.engine);
      this.health = { until: Date.now() + (value.connected ? 60_000 : 15_000), value };
      return value;
    } finally { this.probing = false; }
  }

  async limit(request, resource, run) {
    const limit = resource === "site" ? 3 : 2;
    if (this.inFlight[resource] >= limit) throw new ReviewError(429, "The reviewer is busy. Try again in a moment.");
    this.inFlight[resource]++;
    try {
      // A private, persistent key makes daily client identifiers impractical to reverse.
      // Only the hash is ever handed to quota storage.
      if (!this.quotaKey) {
        const sql = this.ctx.storage.sql;
        sql.exec("CREATE TABLE IF NOT EXISTS quota_key (id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT NOT NULL)");
        sql.exec("INSERT OR IGNORE INTO quota_key VALUES (1, ?)", randomBytes(32).toString("hex"));
        this.quotaKey = sql.exec("SELECT secret FROM quota_key WHERE id=1").one().secret;
      }
      const client = createHmac("sha256", this.quotaKey).update(new Date().toISOString().slice(0, 10))
        .update("\0").update(request.headers.get("CF-Connecting-IP") || "unavailable").digest("hex");
      this.store.reserve(client, resource);
      return await run();
    } finally { this.inFlight[resource]--; }
  }

  async fetch(request) {
    try {
      const path = new URL(request.url).pathname;
      if (!operationalRoutes.has(path)) return unavailable();
      if (path === "/api/learning") {
        const secret = this.env.HOOKLYZE_ADMIN_TOKEN;
        if (!secret || secret.length < 32) return unavailable();
        if (!adminAllowed(request, secret)) return json({ error: "Admin authorization required." }, 401,
          { "WWW-Authenticate": 'Bearer realm="Hooklyze admin"' });
        return request.method === "GET" ? json(this.store.stats()) : wrongMethod("GET");
      }
      if (path === "/api/status") return request.method === "GET"
        ? json({ ...await this.connectionStatus(), siteReader: "Public HTML" }) : wrongMethod("GET");
      if (request.method !== "POST") return wrongMethod("POST");
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) throw new ReviewError(403, "Open the reviewer in this app.");
      const body = await readJSON(request);
      if (path === "/api/feedback") return json(this.store.record(body));
      if (path === "/api/site") {
        const url = publicSiteURL(body.url);
        const preview = body.previewOnly === true;
        return await this.limit(request, preview ? "favicon" : "site", async () => {
          if (preview) return json({ favicon: await previewFavicon(url.origin, request.signal) });
          const site = await readPublicSite(url.href, request.signal);
          const { featureDetails, ...details } = site;
          return json({ ...details, evidence: reviewEvidence(site, typeof body.hook === "string" ? body.hook.slice(0, 500) : "") });
        });
      }
      const { hook, product } = reviewInput(body);
      const visual = body.visualContext ?? "";
      if (typeof visual !== "string" || visual.length > 500) throw new ReviewError(400, "Describe the first shot in 500 characters or fewer.");
      if (this.engine === localEngine) throw new ReviewError(503, "Live reviews are offline. You can still read the film breakdowns.");
      return await this.limit(request, "review", async () => {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]);
        if (product?.url) {
          const site = await readPublicSite(product.url, signal);
          product.url = site.url;
          product.description ||= site.description;
          product.evidence = reviewEvidence(site, hook);
        }
        const { assignment, retrieveEvidence } = this.store.references({ hook, product });
        const review = await reviewWithEngine(hook, product, signal, this.engine, {
          visualContext: visual.trim(), defenderEngine: this.judge, retrieveEvidence,
        });
        let feedbackToken = null;
        if (["keep", "edit"].includes(review.reviewStatus)) {
          try { feedbackToken = this.store.issue(review, assignment); }
          catch { /* Feedback failure must not discard a finished review. */ }
        }
        const communityExampleUsed = Boolean(review.referencesUsed?.some(id => id.startsWith("community:")));
        return json({ ...review, communityExampleUsed, feedbackToken });
      });
    } catch (error) {
      if (error instanceof ReviewError || error instanceof FeedbackError) return json({ error: error.message }, error.status);
      return json({ error: "Something interrupted this request. Please try again." }, 500);
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/films" || url.pathname.startsWith("/api/films/")) {
      if (!["GET", "HEAD"].includes(request.method)) return wrongMethod("GET, HEAD");
      const id = url.pathname.slice("/api/films/".length);
      if (url.pathname !== "/api/films" && !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) return unavailable();
      url.pathname = "/gallery/" + (id || "index") + ".json";
      const response = await env.ASSETS.fetch(new Request(url, request));
      if (response.status === 304 || response.ok && response.headers.get("content-type")?.includes("application/json")) return response;
      return unavailable();
    }
    if (operationalRoutes.has(url.pathname)) return env.DB.getByName("hooklyze").fetch(request);
    if (url.pathname.startsWith("/api/") || url.pathname === "/learning") return unavailable();
    const asset = await env.ASSETS.fetch(request);
    if (!asset.headers.get("content-type")?.includes("text/html")) return asset;
    const response = new Response(asset.body, asset);
    for (const [name, value] of Object.entries(pageHeaders)) response.headers.set(name, value);
    return response;
  },
};
