import { Resolver } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { faviconByteLimit } from "./favicon.mjs";
import { ReviewError } from "./model.mjs";
import { createWebsiteReader } from "./website-reader.mjs";
export { publicSiteURL, extractSite, reviewEvidence } from "./website-reader.mjs";
const maxBytes = 1_500_000;

export function isPublicIPv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (
      b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113));
}

async function readPage(url, signal, kind = "html") {
  // Resolve each redirect once. The socket receives that vetted address while TLS still checks the hostname.
  const resolver = new Resolver({ timeout: 2500, tries: 2 });
  const cancel = () => resolver.cancel();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel, { once: true });
  let answers;
  try { answers = await resolver.resolve4(url.hostname); }
  finally { signal.removeEventListener("abort", cancel); }
  signal.throwIfAborted();
  if (!answers.length || answers.some(ip => !isPublicIPv4(ip))) throw new ReviewError(400, "This website doesn't resolve to a public address.");
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.get(url, {
      agent: false, family: 4, signal, timeout: 9000,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [{ address: answers[0], family: 4 }]) : callback(null, answers[0], 4),
      headers: { "User-Agent": "Hooklyze/1.0 (product page reader)", Accept: kind === "icon" ? "image/png,image/webp,image/svg+xml,image/*;q=0.8,*/*;q=0.1" : "text/html,application/xhtml+xml", "Accept-Encoding": "identity" },
    }, response => {
      const code = response.statusCode;
      if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
        try { resolve({ redirect: new URL(response.headers.location, url).href }); }
        catch { reject(new ReviewError(422, "That site returned an unreadable redirect.")); }
        response.destroy();
        return;
      }
      const type = response.headers["content-type"] || "";
      if (kind === "icon" && (code < 200 || code >= 300 || /^text\/html/i.test(type) || Number(response.headers["content-length"]) > faviconByteLimit)) {
        reject(new Error("Unavailable favicon"));
        response.destroy();
        return;
      }
      if (kind !== "icon" && (code < 200 || code >= 300 || !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type))) {
        reject(new ReviewError(422, "That page didn't return public HTML. Describe the product in your own words."));
        response.destroy();
        return;
      }
      const chunks = [];
      let size = 0;
      let headTail = "";
      const limit = kind === "head" ? 128 * 1024 : maxBytes;
      response.on("data", chunk => {
        if (kind === "icon" && size + chunk.length > faviconByteLimit) {
          reject(new Error("Oversize favicon"));
          response.destroy();
          return;
        }
        const accepted = kind === "icon" ? chunk : chunk.subarray(0, limit - size);
        chunks.push(accepted);
        size += accepted.length;
        const headText = kind === "head" ? headTail + accepted.toString("latin1") : "";
        headTail = headText.slice(-16);
        if (size >= limit || /<\/head\s*>|<body[\s>]/i.test(headText)) {
          resolve({ html: Buffer.concat(chunks).toString("utf8") });
          response.destroy();
        }
      });
      response.on("end", () => resolve(kind === "icon" ? { bytes: Buffer.concat(chunks) } : { html: Buffer.concat(chunks).toString("utf8") }));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("Timed out")));
    request.on("error", reject);
  });
}

export const { readPublicSite, previewFavicon } = createWebsiteReader(readPage);
