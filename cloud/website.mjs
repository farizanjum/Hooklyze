import { Buffer } from "node:buffer";
import { faviconByteLimit } from "../server/favicon.mjs";
import { ReviewError } from "../server/model.mjs";
import { createWebsiteReader, publicSiteURL } from "../server/website-reader.mjs";

// Use the public Internet fetcher exclusively. Never forward request headers,
// service bindings, private-network access, or cookies to a submitted site.
export async function readPublicResource(address, signal, kind = "html") {
  const url = publicSiteURL(address.href);
  const response = await fetch(url.href, {
    signal, redirect: "manual",
    headers: { Accept: kind === "icon" ? "image/*" : "text/html,application/xhtml+xml" },
  });
  const reader = response.body?.getReader();
  try {
    const location = response.headers.get("Location");
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      return { redirect: publicSiteURL(new URL(location, url).href).href };
    }
    const type = response.headers.get("Content-Type") || "";
    if (!response.ok || !reader || (kind === "icon"
      ? /^text\/html/i.test(type)
      : !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type))) {
      throw new ReviewError(422, "That site didn’t return a readable page.");
    }
    const limit = kind === "icon" ? faviconByteLimit : kind === "head" ? 128 * 1024 : 1_500_000;
    if (kind === "icon" && Number(response.headers.get("Content-Length")) > limit) throw Error("Oversize icon");
    const chunks = [];
    let size = 0, tail = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (kind === "icon" && value.length + size > limit) throw Error("Oversize icon");
      const chunk = Buffer.from(value.subarray(0, limit - size));
      chunks.push(chunk);
      size += chunk.length;
      if (kind === "head") {
        const current = tail + chunk.toString("latin1");
        if (/<\/head\s*>|<body[\s>]/i.test(current)) break;
        tail = current.slice(-16);
      }
      if (kind !== "icon" && size >= limit) break;
    }
    const bytes = Buffer.concat(chunks, size);
    return kind === "icon" ? { bytes } : { html: bytes.toString("utf8") };
  } finally {
    if (reader) await reader.cancel().catch(() => {});
  }
}

export const { readPublicSite, previewFavicon } = createWebsiteReader(readPublicResource);
