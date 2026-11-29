import { access, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { cleanBuildOutputDir, getWorkerBundleDir, writeAssets, writeRootConfig, writeWorkerConfig } from "@cloudflare/build-output-utils";
import config from "../cloudflare.config.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const assets = resolve(root, "dist");
await Promise.all(["index.html", "gallery/index.json"].map(file => access(join(assets, file))));
await cleanBuildOutputDir(root);
const bundle = getWorkerBundleDir(root);
await mkdir(bundle, { recursive: true });
await build({
  absWorkingDir: root, entryPoints: [config.worker.entrypoint], outfile: join(bundle, "worker.mjs"),
  bundle: true, format: "esm", platform: "neutral", target: "es2022", external: ["node:*","cloudflare:*"],
  minify: true, legalComments: "none",
});
await writeAssets({root, sourceDirectory: assets});
await writeWorkerConfig({root, config: config.worker, manifest: {type: "partial", mainModule: "worker.mjs", modules: {}}});
await writeRootConfig({root, buildContext: {isPreview: false, mode: "production"}});
console.log("Prepared Cloudflare Worker, SQLite Durable Object and static assets.");
