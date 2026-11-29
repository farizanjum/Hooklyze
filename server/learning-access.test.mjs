import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

async function withApp(adminToken, run) {
  const state = await mkdtemp(join(tmpdir(), "hooklyze-learning-"));
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, PORT: "0", HOOKLYZE_ADMIN_TOKEN: adminToken, COLD_OPEN_STATE_DIR: state,
      GROQ_API_KEY: "offline-test" },
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout });
  try {
    for await (const line of lines) {
      const address = line.match(/^Hooklyze is running at (http:\/\/127\.0\.0\.1:\d+)$/)?.[1];
      if (address) return await run(address);
    }
    throw Error("Server stopped before listening");
  } finally {
    lines.close();
    child.kill();
    await exited;
    await rm(state, { recursive: true, force: true });
  }
}

test("learning statistics are unavailable until an admin secret is configured", async () => {
  await withApp("", async base => {
    const result = await fetch(base + "/api/learning");
    assert.equal(result.status, 404);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.equal((await fetch(base + "/api/films/slash")).status, 200);
  });
});

test("only a server-side bearer credential can read the aggregate report", async () => {
  const key = randomBytes(32).toString("hex");
  await withApp(key, async base => {
    const endpoint = base + "/api/learning";
    for (const headers of [{}, { Authorization: "Bearer invalid" }, { Origin: base }]) {
      const denied = await fetch(endpoint, { headers });
      assert.equal(denied.status, 401);
      assert.equal((await denied.json()).exposures, undefined);
    }
    const headers = { Authorization: "Bearer " + key };
    const ok = await fetch(endpoint, { headers });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).exposures, 0);
    assert.equal((await fetch(endpoint, { method: "POST", headers })).status, 405);
  });
});
