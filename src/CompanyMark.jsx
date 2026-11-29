import { useState } from "react";
import marks from "../data/company-marks.json";

const knownDomains = new Set(Object.values(marks));
const siteIcons = import.meta.glob("./site-icons/*.webp", { eager: true, import: "default", query: "?url" });
export function localMark(domain) {
  if (!domain) return "";
  return siteIcons["./site-icons/" + domain + ".webp"] ||
    (knownDomains.has(domain) ? "/art/marks/" + domain + ".webp" : "");
}

export function CompanyMark({ film, product, className = "company-mark", fallback = null }) {
  const [failed, setFailed] = useState(() => new Set());
  let domain = marks[film?.id];
  if (product?.url) {
    try { domain = new URL(product.url).hostname.replace(/^www\./, ""); } catch { /* Manual brief */ }
  }
  const icon = product?.favicon;
  const supplied = /^data:image\/(?:png|jpeg|gif|webp|x-icon|svg\+xml);base64,/i.test(icon || "") ? icon : "";
  const src = [supplied, localMark(domain)].find(url => url && !failed.has(url));
  if (!src) return fallback;
  return <img className={className} src={src} alt="" aria-hidden="true" draggable="false"
    decoding="async" onError={() => setFailed(previous => new Set([...previous, src]))} />;
}
