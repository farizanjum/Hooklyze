import { Parser } from "htmlparser2";

export const faviconByteLimit = 128 * 1024;
const allowedShapes = new Set("svg g path circle ellipse rect line polygon polyline defs linearGradient radialGradient stop clipPath mask title desc".split(" "));
const allowedAttributes = new Set("xmlns version viewBox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points id transform fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity stroke-miterlimit clip-rule clip-path mask opacity offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod preserveAspectRatio color role aria-hidden focusable".split(" "));

// Only self-contained, static geometry is eligible for an SVG data image.
// Complex SVGs can fall through to another publisher icon or the monogram.
function staticSvg(bytes) {
  const source = bytes.toString("utf8").trim().replace(/^<\?xml\s+[^?]*\?>\s*/i, "");
  if (!/^<svg[\s>]/.test(source) || /<!|<\?/.test(source)) return false;
  let valid = true;
  let elements = 0;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (++elements > 1000 || !allowedShapes.has(name)) valid = false;
      for (const [key, value] of Object.entries(attributes)) {
        if (!allowedAttributes.has(key) || (key === "xmlns" && value !== "http://www.w3.org/2000/svg")) valid = false;
        if (/url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/i.test(value)) valid = false;
        if (/[\\@]/.test(value)) valid = false;
      }
    },
    onerror() { valid = false; },
  }, { xmlMode: true, decodeEntities: true });
  parser.end(source);
  return valid && elements > 0;
}

export function faviconImage(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 6 || bytes.length > faviconByteLimit) return null;
  let type;
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) && bytes.length >= 24 && bytes.toString("ascii", 12, 16) === "IHDR") type = "image/png";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) type = "image/jpeg";
  else if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) type = "image/gif";
  else if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") type = "image/webp";
  else if (bytes.readUInt16LE(0) === 0 && bytes.readUInt16LE(2) === 1 && bytes.readUInt16LE(4) > 0 && 6 + 16 * bytes.readUInt16LE(4) <= bytes.length) type = "image/x-icon";
  else if (staticSvg(bytes)) type = "image/svg+xml";
  return type ? `data:${type};base64,${bytes.toString("base64")}` : null;
}

function inlineIcon(value) {
  if (value.length > 3 * faviconByteLimit) return null;
  const match = /^data:image\/[\w.+-]+(?:;charset=[\w-]+)?(;base64)?,(.*)$/is.exec(value);
  if (!match) return null;
  try {
    const bytes = match[1] ? Buffer.from(match[2], "base64") : Buffer.from(decodeURIComponent(match[2]));
    return faviconImage(bytes);
  } catch { return null; }
}

export function faviconCandidates(links, pageUrl, baseHref) {
  let base = pageUrl;
  try {
    const declared = new URL(baseHref || pageUrl, pageUrl);
    if (["https:", "http:"].includes(declared.protocol)) base = declared.href;
  } catch { /* Use the final page URL for malformed base markup. */ }
  const choices = [];
  for (const link of links) {
    const rel = (link.rel || "").toLowerCase().split(/\s+/);
    const icon = rel.includes("icon");
    if (!icon && !rel.includes("apple-touch-icon") && !rel.includes("apple-touch-icon-precomposed")) continue;
    if (!link.href) continue;
    try {
      const resolved = new URL(link.href, base);
      if (!["http:", "https:", "data:"].includes(resolved.protocol)) continue;
      const svg = /svg/i.test(link.type || "") || /\.svg$/i.test(resolved.pathname);
      choices.push({ url: resolved.href, rank: Number(svg) * 2 + Number(!icon) });
    } catch { /* Ignore broken entries without hiding the rest of the page. */ }
  }
  choices.sort((a, b) => a.rank - b.rank);
  const declared = [...new Set(choices.map(item => item.url))].slice(0, 3);
  return [...new Set([...declared, new URL("/favicon.ico", pageUrl).href])];
}

export async function resolveFavicon(candidates, signal, { parseUrl, read }) {
  const budget = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
  for (const candidate of candidates) {
    if (budget.aborted) break;
    try {
      if (candidate.startsWith("data:")) {
        const result = inlineIcon(candidate);
        if (result) return result;
        continue;
      }
      const attempt = AbortSignal.any([budget, AbortSignal.timeout(1800)]);
      let url = parseUrl(candidate);
      for (let hop = 0; hop < 3; hop++) {
        const response = await read(url, attempt, "icon");
        if (response.redirect) {
          url = parseUrl(response.redirect);
          continue;
        }
        const result = faviconImage(response.bytes);
        if (result) return result;
        break;
      }
    } catch { /* A failed icon must not discard usable product copy. */ }
  }
  return null;
}
