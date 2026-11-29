// Use with node --import to pace the live benchmark on shared provider quotas.
// Only the original endpoint receives requests. No bodies or credentials are logged.
import { setTimeout as delay } from "node:timers/promises";

const request = globalThis.fetch;
let nextAt = 0;
globalThis.fetch = async function pacedRequest(url, options) {
  if (!String(url).endsWith("/chat/completions")) return request(url, options);
  for (let attempt = 0; ; attempt++) {
    await delay(Math.max(0, nextAt - Date.now()), undefined, {signal: options.signal});
    const response = await request(url, options);
    nextAt = Date.now() + 3000;
    if (response.status !== 429) return response;
    const retry = response.headers.get("retry-after");
    const seconds = retry && Number.isFinite(Number(retry)) ? Number(retry)
      : retry && Number.isFinite(Date.parse(retry)) ? (Date.parse(retry) - Date.now()) / 1000 : 30;
    const wait = Math.max(5, Math.ceil(seconds) + 2);
    console.log("Provider rate limit. Retry after", wait, "seconds.");
    if (attempt > 1 || wait > 54) return response;
    nextAt = Date.now() + wait * 1000;
    await response.body?.cancel();
  }
};
