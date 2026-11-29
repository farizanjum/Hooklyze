import { Parser } from "htmlparser2";
import { faviconCandidates, resolveFavicon } from "./favicon.mjs";
import { ReviewError } from "./model.mjs";
import { parseWebsite, websiteHint } from "./input-validation.mjs";

const blockedPage = /just a moment|security checkpoint|checking your browser|access denied|enable javascript and cookies to continue|attention required!.*cloudflare/i;
const boilerplate = /(?:privacy policy|terms (?:of use|of service)|all rights reserved|accept (?:all )?cookies|sign (?:in|up) (?:with|to continue)|skip to (?:main )?content)/i;
const clean = value => value.replace(/\s+/g, " ").trim();
const clip = (value, n) => {
  if (value.length <= n) return value;
  const prefix = value.slice(0, n - 1).replace(/\s+\S*$/, "").trim();
  const complete = prefix.match(/^.*[.!?](?=\s|$)/u)?.[0];
  return complete && complete.length >= 24 ? complete : prefix + "…";
};

export function publicSiteURL(input) {
  const url = parseWebsite(input);
  if (!url) throw new ReviewError(400, websiteHint);
  return url;
}

export function extractSite(html, url) {
  const ignored = new Set(["script", "style", "nav", "footer", "form", "svg", "noscript", "template", "aside"]);
  const fields = new Set(["title", "h1", "h2", "h3", "h4", "p", "li"]);
  const stack = [];
  let hidden = 0;
  let section;
  let title = "";
  let description = "";
  let siteName = "";
  let appName = "";
  let baseHref = "";
  const links = [];
  const blocks = [];
  const featureDetails = [];
  let featureHeading;
  // React sends some visible page sections in hidden containers, then reveals
  // them by boundary ID. Recognize that markup without running site scripts.
  const streamed = new Set(Array.from(html.matchAll(/\$RC\("(B:[\w-]+)","(S:[\w-]+)"\)/g), match => match[2]));
  const parser = new Parser({
    onopentag(tag, attrs) {
      const skip = ignored.has(tag) || ("hidden" in attrs && !streamed.has(attrs.id)) || attrs["aria-hidden"] === "true";
      stack.push(skip);
      if (skip) hidden++;
      if (hidden) return;
      if (tag === "base" && !baseHref && attrs.href) baseHref = attrs.href;
      if (tag === "link" && attrs.href && /icon/i.test(attrs.rel || "") && links.length < 24) links.push(attrs);
      if (tag === "meta" && attrs.content) {
        const key = (attrs.property || attrs.name || "").toLowerCase();
        if (key === "og:site_name" && !siteName) siteName = clean(attrs.content);
        if (key === "application-name" && !appName) appName = clean(attrs.content);
      }
      if (tag === "meta" && ["description", "og:description", "twitter:description"].includes((attrs.name || attrs.property || "").toLowerCase()) && attrs.content && !description) description = clip(clean(attrs.content), 360);
      if (fields.has(tag) && !section) section = { tag, depth: stack.length, text: "" };
      if (section && tag === "br") section.text += " ";
    },
    ontext(value) { if (!hidden && section && section.text.length < 1200) section.text += value; },
    onclosetag() {
      if (section?.depth === stack.length) {
        const text = clean(section.text);
        if (section.tag === "title") title = clip(text, 180);
        if (/^h[1-4]$/.test(section.tag)) {
          featureHeading = /^h[3-4]$/.test(section.tag) && text.length >= 3 && text.length <= 85 ? text : "";
        }
        if (section.tag === "p" && featureHeading) {
          if (text.length >= 25 && !boilerplate.test(text) && featureDetails.length < 50) {
            const item = clip(featureHeading + " — " + text, 300);
            if (!featureDetails.includes(item)) featureDetails.push(item);
          }
          featureHeading = "";
        }
        if (section.tag !== "title" && text.length >= 12 && blocks.length < 220 && !boilerplate.test(text)) blocks.push({ text: clip(text, 300), tag: section.tag });
        section = undefined;
      }
      if (stack.pop()) hidden--;
    },
  });
  parser.end(html);
  if (blockedPage.test(title)) throw new ReviewError(422, "That site needs a browser check. Describe the product instead.");
  if (boilerplate.test(description) || blockedPage.test(description)) description = "";
  const rank = row => ({ h1: 3, p: 3, h2: 2, li: 1, h3: 1 }[row.tag] || 0)
    + Number(row.text.length > 45) + Number(/\b(?:lets?|helps?|turns?|find|track|build|create|connect|send|collect|watch|organize|record|write|read|manage|share)\b/i.test(row.text));
  const evidence = [...new Set([description, ...blocks.sort((a, b) => rank(b) - rank(a)).map(row => row.text)].filter(Boolean))].slice(0, 6);
  if (!evidence.some(line => line.length >= 24)) throw new ReviewError(422, "There wasn't enough readable product copy on that page. Describe what it does.");
  const hostname = new URL(url).hostname.replace(/^www\./, "");
  const titlePart = title.split(/\s+[|–—-]\s+|\s*[|]\s*/).find(part => part && !/^(?:home|welcome|homepage)$/i.test(part.trim()));
  const productName = [siteName, appName, titlePart].find(value => value && value.length <= 80) || hostname;
  return { url, title: title || hostname, productName, description: description || evidence[0], evidence, featureDetails, iconCandidates: faviconCandidates(links, url, baseHref) };
}

// Product homepages often mix their actual use cases with unrelated copy.
// Reuse the cached page and pick supporting examples for this specific draft.
export function reviewEvidence(site, hook) {
  if (!hook || !site.featureDetails?.length) return site.evidence;
  const words = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const stop = new Set("for and the your with this that are our was from would could have what does who how you into why".split(" "));
  const terms = [...new Set(words(hook).filter(word => word.length > 1 && !stop.has(word)))];
  const distinct = new Map();
  for (const detail of site.featureDetails) {
    const copy = detail.split(" — ").slice(1).join(" — ") || detail;
    if (!distinct.has(copy.toLowerCase())) distinct.set(copy.toLowerCase(), detail);
  }
  const ranked = [...distinct.values()].map(detail => {
    const tokens = new Set(words(detail));
    return {detail, score: terms.reduce((sum, term) => sum + (tokens.has(term) ? term.length : 0), 0)};
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  const examples = ranked.map(row => row.detail);
  const other = site.evidence.filter(text => !examples.some(detail => detail.endsWith(text)));
  return [...new Set([site.description, ...examples, ...other].filter(Boolean))].slice(0, 6);
}

export function createWebsiteReader(readPage) {
  const cache = new Map();
  const iconCache = new Map();
  async function readPublicSite(input, clientSignal) {
    const first = publicSiteURL(input);
    const cached = cache.get(first.href);
    if (cached && cached.until > Date.now()) return cached.value;
    const signal = AbortSignal.any([clientSignal, AbortSignal.timeout(12_000)]);
    let url = first;
    try {
      for (let hop = 0; hop <= 3; hop++) {
        const page = await readPage(url, signal);
        if (!page.redirect) {
          const { iconCandidates, ...details } = extractSite(page.html, url.href);
          const favicon = await resolveFavicon(iconCandidates, signal, { parseUrl: publicSiteURL, read: readPage });
          clientSignal.throwIfAborted();
          const value = { ...details, favicon };
          for (const key of new Set([first.href, url.href])) {
            if (cache.size >= 64) cache.delete(cache.keys().next().value);
            cache.set(key, { until: Date.now() + 600_000, value });
          }
          return value;
        }
        url = publicSiteURL(page.redirect);
      }
    } catch (error) {
      if (error instanceof ReviewError) throw error;
      throw new ReviewError(422, "We couldn't read that website. You can still describe the product yourself.");
    }
    throw new ReviewError(422, "That website redirected too many times. Paste its final public address.");
  }

  async function previewFavicon(input, clientSignal) {
    const origin = publicSiteURL(input).origin;
    const saved = iconCache.get(origin);
    if (saved && saved.until > Date.now()) return saved.icon;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, clientSignal, AbortSignal.timeout(4500)]);
    const direct = origin + "/favicon.ico";
    const lookup = async urls => {
      const icon = await resolveFavicon(urls, signal, { parseUrl: publicSiteURL, read: readPage });
      if (!icon) throw Error("No icon");
      return icon;
    };
    async function declaredIcon() {
      let page = publicSiteURL(origin);
      for (let hop = 0; hop <= 3; hop++) {
        const result = await readPage(page, signal, "head");
        if (result.redirect) { page = publicSiteURL(result.redirect); continue; }
        const links = [];
        let base;
        new Parser({ onopentag(tag, attributes) {
          if (tag === "link") links.push(attributes);
          if (tag === "base" && !base) base = attributes.href;
        }}).end(result.html);
        return lookup(faviconCandidates(links, page.href, base).filter(url => url !== direct));
      }
      throw Error("No icon");
    }
    let icon;
    try { icon = await Promise.any([lookup([direct]), declaredIcon()]); }
    catch { icon = null; }
    finally { controller.abort(); }
    clientSignal.throwIfAborted();
    if (iconCache.size >= 128) iconCache.delete(iconCache.keys().next().value);
    iconCache.set(origin, { icon, until: Date.now() + (icon ? 86400000 : 60000) });
    return icon;
  }
  return { readPublicSite, previewFavicon };
}
