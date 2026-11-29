import { readPublicSite } from "../server/site.mjs";
import { stdin } from "node:process";

let input = "";
for await (const chunk of stdin) input += chunk;
const domains = JSON.parse(input);
const icons = {};
async function worker() {
  while (domains.length) {
    const domain = domains.shift();
    try {
      const site = await readPublicSite("https://" + domain, AbortSignal.timeout(7000));
      const finalHost = new URL(site.url).hostname.replace(/^www\./, "");
      if (site.favicon && finalHost === domain) icons[domain] = site.favicon;
    } catch { /* A site without an identifiable icon stays text-only. */ }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));
process.stdout.write(JSON.stringify(icons));
