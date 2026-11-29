import assert from "node:assert/strict";
import test from "node:test";
import { faviconByteLimit, faviconCandidates, faviconImage, resolveFavicon } from "./favicon.mjs";
import { extractSite, publicSiteURL } from "./site.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kOt8AAAAASUVORK5CYII=", "base64");
const signal = new AbortController().signal;
const description = '<meta name="description" content="A shared project dashboard for editors and producers.">';

test("reads a site's own product name and resolves icon metadata after redirects", () => {
  const details = extractSite(`<head><title>Home | OpenDirectory</title>${description}<base href="/assets/">
    <meta name="application-name" content="OD">
    <meta property="og:site_name" content="opendirectory">
    <link rel="icon" type="image/svg+xml" href="shape.svg">
    <link rel="shortcut icon" href="mark.png"><link rel="apple-touch-icon" href="mark.png"></head>`,
  "https://example.com/en/home");
  assert.equal(details.productName, "opendirectory");
  assert.deepEqual(details.iconCandidates, [
    "https://example.com/assets/mark.png",
    "https://example.com/assets/shape.svg",
    "https://example.com/favicon.ico",
  ]);
  assert.equal(extractSite(`<title>Home | OpenDirectory</title>${description}`, "https://example.com").productName, "OpenDirectory");
  assert.equal(extractSite(description, "https://www.example.com/").productName, "example.com");
});

test("prefers declared icons and includes one conventional fallback", () => {
  const links = [
    { rel: "preload", href: "/some-photo.png" },
    { rel: "ICON", href: "ftp://example.com/icon.png" },
    { rel: "icon", href: "/favicon.ico" },
    { rel: "apple-touch-icon", href: "//cdn.example.com/touch.png" },
  ];
  assert.deepEqual(faviconCandidates(links, "https://example.com/", "/media/"), [
    "https://example.com/favicon.ico", "https://cdn.example.com/touch.png",
  ]);
});

test("checks image bytes, bounds image size, and supports common static vector icons", () => {
  assert.match(faviconImage(png), /^data:image\/png;base64,/);
  assert.equal(faviconImage(Buffer.from("<html><p>Unavailable</p></html>")), null);
  assert.equal(faviconImage(Buffer.alloc(faviconByteLimit + 1)), null);
  assert.match(faviconImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><path fill="#fff" d="M0 0h12v12H0z"/></svg>')), /^data:image\/svg\+xml;base64,/);
  assert.equal(faviconImage(Buffer.from('<svg><image href="https://example.com/photo.png"/></svg>')), null);
  assert.equal(faviconImage(Buffer.from('<svg><circle fill="url(https://example.com/paint)"/></svg>')), null);
});

test("validates redirects and falls through to the site's own next image", async () => {
  const seen = [];
  const data = await resolveFavicon([
    "https://example.com/old-icon", "https://example.com/missing", "https://example.com/good",
  ], signal, {
    parseUrl: publicSiteURL,
    async read(url) {
      seen.push(url.href);
      if (url.pathname === "/old-icon") return { redirect: "http://localhost/icon.png" };
      if (url.pathname === "/missing") return { bytes: Buffer.from("Not an image") };
      return { bytes: png };
    },
  });
  assert.deepEqual(seen, ["https://example.com/old-icon", "https://example.com/missing", "https://example.com/good"]);
  assert.equal(data, faviconImage(png));
});

test("uses an inline image without network access and returns null when no image is usable", async () => {
  const read = async () => { throw new Error("Unexpected request"); };
  const inline = await resolveFavicon([faviconImage(png)], signal, { parseUrl: publicSiteURL, read });
  assert.equal(inline, faviconImage(png));
  assert.equal(await resolveFavicon(["data:text/html;base64,SGk=", "https://example.com/missing"], signal, { parseUrl: publicSiteURL, read }), null);
  assert.equal(await resolveFavicon(["https://example.com/icon"], AbortSignal.abort(), { parseUrl: publicSiteURL, read }), null);
});
