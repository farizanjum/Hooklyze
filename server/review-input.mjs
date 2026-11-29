import { ReviewError } from "./model.mjs";
import { hookIssue } from "./input-validation.mjs";
import { publicSiteURL } from "./website-reader.mjs";

export function reviewInput(body) {
  if (body.hook != null && typeof body.hook !== "string") throw new ReviewError(400, "Write the opening line as text.");
  const submitted = body.hook || "";
  const hook = submitted.trim() ? submitted : "";
  const issue = submitted.length > 500 || hook ? hookIssue(submitted) : "";
  if (issue) throw new ReviewError(400, issue);
  if (!body.product) {
    if (!hook) throw new ReviewError(400, "Tell us what the product does or paste an opening line.");
    return { hook, product: null };
  }
  const raw = body.product;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ReviewError(400, "Describe your product in a sentence.");
  if (raw.description != null && typeof raw.description !== "string") throw new ReviewError(400, "Write the product description as text.");
  const description = (raw.description || "").trim();
  if (description.length > 1500 || (description && description.length < 3)) throw new ReviewError(400, "Keep the product description between 3 and 1,500 characters.");
  const evidence = raw.evidence ?? [];
  if (!Array.isArray(evidence) || evidence.length > 6 || evidence.some(x => typeof x !== "string" || x.length > 360)) throw new ReviewError(400, "Use up to six short product facts.");
  const url = raw.url ? publicSiteURL(raw.url).href : "";
  if (!url && !description && !evidence.some(x => x.trim())) throw new ReviewError(400, "Give us a product description or its public website.");
  return { hook, product: { description, url, evidence: evidence.map(x => x.trim()).filter(Boolean) } };
}
