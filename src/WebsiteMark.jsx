import { useEffect, useState } from "react";
import { parseWebsite } from "../server/input-validation.mjs";
import { Globe } from "lucide-react";
import { CompanyMark, localMark } from "./CompanyMark";

const seen = new Map();
try {
  for (const [origin, icon] of JSON.parse(sessionStorage.getItem("hooklyze.site-icons") || "[]")) {
    seen.set(origin, icon);
  }
} catch { /* Storage may be disabled. */ }

function remember(origin, icon) {
  if (seen.size >= 12) seen.delete(seen.keys().next().value);
  seen.set(origin, icon);
  try { sessionStorage.setItem("hooklyze.site-icons", JSON.stringify([...seen])); } catch { /* Use memory only. */ }
}

export function WebsiteMark({ value, post, busy, pasted }) {
  const origin = parseWebsite(value)?.origin || "";
  const cached = origin && localMark(new URL(origin).hostname.replace(/^www\./, ""));
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!origin || cached || busy || seen.has(origin) || preview?.origin === origin) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { favicon } = await post("/api/site", { url: origin, previewOnly: true }, controller.signal);
        if (controller.signal.aborted) return;
        if (favicon) remember(origin, favicon);
        setPreview({ origin, favicon });
      } catch {
        if (!controller.signal.aborted) setPreview({ origin, favicon: null });
      }
    }, pasted ? 0 : 120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [origin, cached, busy, pasted, post, preview?.origin]);
  return <span className="website-mark" aria-hidden="true"><CompanyMark
    product={{ url: origin, favicon: seen.get(origin) || (preview?.origin === origin ? preview.favicon : null) }}
    fallback={<Globe size={18} />} /></span>;
}
