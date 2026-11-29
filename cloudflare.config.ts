import { bindings, defineConfig, defineWorker, exports } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "hooklyze",
    entrypoint: "./cloud/worker.mjs",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    workersDev: true,
    previewUrls: false,
    assets: { notFoundHandling: "none", runWorkerFirst: ["/", "/index.html", "/api/*", "/learning"] },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.durableObject({ worker: "hooklyze", exportName: "HooklyzeStore" }),
    },
    exports: { HooklyzeStore: exports.durableObject({ storage: "sqlite" }) },
    observability: { enabled: false },
  }),
});
