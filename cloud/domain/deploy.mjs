import { readFile } from "node:fs/promises";

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!/^[a-f0-9]{32}$/.test(account || "") || !token) {
  throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN for the target account.");
}
const name = "hooklyze-domain";
const base = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${name}`;
async function api(path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    redirect: "error",
    headers: { Authorization: "Bearer " + token, ...options.headers },
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(`Cloudflare returned ${response.status}: ` +
      (data.errors || []).map(item => `${item.code} ${item.message}`).join(", "));
  }
  return data.result;
}
const bindings = { HOOKLYZE: { service: "hooklyze", environment: "production" } };
const project = await api("");
if (project.production_branch !== "main") throw new Error("Expected a main production branch");
await api("", {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ deployment_configs: { production: { services: bindings } } }),
});

// Pages direct upload accepts a nested multipart ES module bundle. No static
// files are uploaded here. The application Worker owns its versioned assets.
const worker = new FormData();
worker.set("metadata", JSON.stringify({ main_module: "_worker.js" }));
worker.set("_worker.js", new Blob([await readFile(new URL("_worker.js", import.meta.url))],
  { type: "application/javascript+module" }), "_worker.js");
const deployment = new FormData();
deployment.set("manifest", "{}");
deployment.set("branch", "main");
deployment.set("_worker.bundle", await new Response(worker).blob(), "_worker.bundle");
const uploaded = await api("/deployments", { method: "POST", body: deployment });
console.log("Pages relay deployment", uploaded.id, uploaded.url);
const timeout = Date.now() + 120_000;
while (Date.now() < timeout) {
  const { latest_stage: stage } = await api("/deployments/" + uploaded.id);
  if (stage?.name === "deploy" && stage.status === "success") {
    console.log("Pages relay deployed to", project.subdomain);
    process.exit(0);
  }
  if (["failure", "canceled"].includes(stage?.status)) throw new Error("Pages relay " + stage.status);
  await new Promise(resolve => setTimeout(resolve, 2000));
}
throw new Error("Pages relay deployment did not finish within two minutes");
