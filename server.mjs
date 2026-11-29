import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { generateReview, ReviewError, status } from "./server/reviewer.mjs";
import { startPreparedEngine } from "./server/engine.mjs";
import { readPublicSite, publicSiteURL, reviewEvidence, previewFavicon } from "./server/site.mjs";
import { FeedbackError, getFeedbackStats, issueFeedbackToken, recordReviewFeedback } from "./server/feedback.mjs";
import { reviewReferences } from "./server/review-references.mjs";

import { handleFilmRead } from "./server/catalog.mjs";
import { reviewInput } from "./server/review-input.mjs";
const app = dirname(fileURLToPath(import.meta.url));
const dist = resolve(app, "dist");
const port = Number(process.env.PORT || 4177);
const host = "127.0.0.1";
const configuredAdminToken = process.env.HOOKLYZE_ADMIN_TOKEN;
const tokenDigest = value => createHash("sha256").update(value).digest();
const adminDigest = configuredAdminToken?.length >= 32 ? tokenDigest(configuredAdminToken) : null;
const quotaFile = resolve(process.env.COLD_OPEN_STATE_DIR || resolve(app, ".local"), "quota.json");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon", ".mp4": "video/mp4" };
let active = 0;
let activeSites = 0;
let activePreviews = 0;

function json(res, code, value) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

async function readJSON(req) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") throw new ReviewError(415, "Send your hook as JSON.");
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 20_000) throw new ReviewError(413, "That request is too long. Shorten the product description.");
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new ReviewError(400, "We couldn't read that draft. Try sending it again."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ReviewError(400, "Send a JSON object.");
  return body;
}

function reserveRequest(ip, resource = "review") {
  const file = resource === "review" ? quotaFile : resolve(dirname(quotaFile), resource + "-quota.json");
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  let state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  if (state?.day !== day) state = { day, total: 0, recent: {} };
  // The daily salt prevents correlating client addresses across days. The file holds no submitted text.
  const client = createHash("sha256").update(day + ip).digest("hex").slice(0, 24);
  const recent = (state.recent[client] || []).filter(timestamp => timestamp > now - 600_000);
  if (resource === "favicon" && (recent.length >= 8 || state.total >= 80)) throw new ReviewError(429, "Website previews are busy.");
  if (recent.length >= 8) throw new ReviewError(429, resource === "site" ? "You've read eight pages in ten minutes. You can enter the product description yourself." : "You've run eight takes in ten minutes. Give it a few minutes, then try again.");
  if (state.total >= 80) throw new ReviewError(429, resource === "site" ? "Today's website reads are used up. Enter the product description yourself." : "Today's review budget is used up. It resets at midnight UTC.");
  state.recent[client] = [...recent, now];
  state.total++;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
  renameSync(file + ".tmp", file);
}

function validOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    const origin = new URL(req.headers.origin);
    return ["http:", "https:"].includes(origin.protocol) && (origin.host === req.headers.host || ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
  } catch { return false; }
}

function serveFile(req, res, pathname) {
  if (!["GET", "HEAD"].includes(req.method)) throw new ReviewError(405, "Use GET to open this page.");
  if (pathname.split("/").some(part => part.startsWith(".") || part.includes("\\") || part.includes(":") || part.includes("\0"))) throw new ReviewError(404, "Page not found.");
  let file = resolve(dist, "." + pathname);
  if (file !== dist && !file.startsWith(dist + sep)) throw new ReviewError(404, "Page not found.");
  if (!extname(pathname)) file = resolve(dist, "index.html");
  if (!existsSync(file) || !statSync(file).isFile()) throw new ReviewError(404, "Page not found.");
  const bytes = statSync(file).size;
  let cacheControl = "no-cache";
  if (pathname.startsWith("/assets/")) cacheControl = "public, max-age=31536000, immutable";
  if (pathname.startsWith("/art/marks/") && extname(file) === ".webp") cacheControl = "public, max-age=86400";
  res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Content-Length": bytes, "Cache-Control": cacheControl });
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(file);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || "")) throw new ReviewError(403, "Open the local app to continue.");
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
    catch { throw new ReviewError(400, "That address couldn't be read."); }
    if (pathname === "/api/films" || pathname.startsWith("/api/films/")) return handleFilmRead(req, res, pathname);
    if (pathname === "/api/status" && req.method === "GET") return json(res, 200, { ...await status(), siteReader: "Public HTML" });
    if (pathname === "/api/learning") {
      if (!adminDigest) return json(res, 404, { error: "Endpoint unavailable." });
      const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || "")?.[1];
      if (!token || !timingSafeEqual(tokenDigest(token), adminDigest)) {
        res.setHeader("WWW-Authenticate", 'Bearer realm="Hooklyze admin"');
        return json(res, 401, { error: "Admin authorization required." });
      }
      if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return json(res, 405, { error: "Use GET to read learning statistics." });
      }
      return json(res, 200, getFeedbackStats());
    }
    if (pathname === "/api/feedback" && req.method === "POST") {
      if (!validOrigin(req)) throw new ReviewError(403, "Use the feedback buttons on your review.");
      return json(res, 200, recordReviewFeedback(await readJSON(req)));
    }
    if (pathname === "/api/site" && req.method === "POST") {
      if (!validOrigin(req)) throw new ReviewError(403, "Open the website reader in this app.");
      const { url, hook, previewOnly } = await readJSON(req);
      const address = publicSiteURL(url);
      const preview = previewOnly === true;
      if (preview ? activePreviews >= 2 : activeSites >= 3) throw new ReviewError(429, "Websites are loading. Try again in a moment.");
      reserveRequest(req.socket.remoteAddress || host, preview ? "favicon" : "site");
      const controller = new AbortController();
      res.once("close", () => { if (!res.writableEnded) controller.abort(); });
      if (preview) activePreviews++; else activeSites++;
      try {
        if (preview) return json(res, 200, { favicon: await previewFavicon(address.origin, controller.signal) });
        const site = await readPublicSite(address.href, controller.signal);
        const { featureDetails, ...details } = site;
        return json(res, 200, { ...details, evidence: reviewEvidence(site, typeof hook === "string" ? hook.slice(0, 500) : "") });
      }
      finally { if (preview) activePreviews--; else activeSites--; }
    }
    if (pathname === "/api/review" && req.method === "POST") {
      if (!validOrigin(req)) throw new ReviewError(403, "Open the review in this app.");
      const body = await readJSON(req);
      const { hook, product } = reviewInput(body);
      const visualContext = body.visualContext ?? "";
      if (typeof visualContext !== "string" || visualContext.length > 500) throw new ReviewError(400, "Describe the first shot in 500 characters or fewer.");
      if (!hook && !(await status()).connected) throw new ReviewError(503, "Live reviews are offline. You can still read the film breakdowns.");
      if (active >= 2) throw new ReviewError(429, "Two reviews are running. Give it a moment and try again.");
      reserveRequest(req.socket.remoteAddress || host);
      const controller = new AbortController();
      res.once("close", () => { if (!res.writableEnded) controller.abort(); });
      active++;
      try {
        if (product?.url) {
          const site = await readPublicSite(product.url, controller.signal);
          product.url = site.url;
          product.description ||= site.description;
          product.evidence = reviewEvidence(site, hook);
        }
        const references = reviewReferences({ hook, product });
        const review = await generateReview(hook, undefined, controller.signal, undefined, product, {
          visualContext: visualContext.trim(), retrieveEvidence: references.retrieveEvidence,
        });
        let feedbackToken = null;
        if (["keep", "edit"].includes(review.reviewStatus)) {
          try { feedbackToken = issueFeedbackToken(review, references.assignment); }
          catch { /* A completed review remains available if feedback storage is down. */ }
        }
        const communityExampleUsed = Boolean(review.referencesUsed?.some(id => id.startsWith("community:")));
        return json(res, 200, { ...review, communityExampleUsed, feedbackToken });
      }
      finally { active--; }
    }
    if (pathname.startsWith("/api/")) throw new ReviewError(["/api/review","/api/status","/api/site","/api/feedback","/api/learning"].includes(pathname) ? 405 : 404, "That endpoint isn't available for this request.");
    serveFile(req, res, pathname);
  } catch (error) {
    if (res.destroyed || res.headersSent) return;
    json(res, error.status || 500, { error: error instanceof ReviewError || error instanceof FeedbackError ? error.message : "Something interrupted this request. Please try again." });
  }
});
server.headersTimeout = 15_000;
server.requestTimeout = 120_000;
server.listen(port, host, () => {
  console.log("Hooklyze is running at http://" + host + ":" + server.address().port);
  startPreparedEngine().catch(() => console.warn("The local review engine is unavailable."));
});
