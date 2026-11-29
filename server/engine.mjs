import { existsSync, statSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { provider, status } from "./reviewer.mjs";

// Keep the optional multi-gigabyte runtime out of the distributable app.
export async function startPreparedEngine() {
  if (process.platform !== "win32" || provider().token || (await status()).connected) return;
  const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const folders = [process.env.COLD_OPEN_MODEL_DIR, resolve(app, ".local/review-engine"), resolve(app, "../../work/review-engine")].filter(Boolean);
  const folder = folders.find(dir => existsSync(resolve(dir, "engine/llama-server.exe")) && existsSync(resolve(dir, "reviewer.gguf")) && statSync(resolve(dir, "reviewer.gguf")).size === 2497281120);
  if (!folder) return;
  const exe = resolve(folder, "engine/llama-server.exe");
  const devices = spawnSync(exe, ["--list-devices"], { windowsHide: true, encoding: "utf8", timeout: 8000 });
  const device = (devices.stdout + devices.stderr).match(/(Vulkan\d+): NVIDIA/i)?.[1];
  const args = ["--host", "127.0.0.1", "--port", "4181", "--alias", "cold-open-reviewer", "-m", resolve(folder, "reviewer.gguf"), "-c", "4096", "-np", "1", "--sleep-idle-seconds", "300", "--no-ui", "--no-webui-mcp-proxy"];
  if (device) args.push("--device", device, "-ngl", "99");
  const model = spawn(exe, args, { cwd: dirname(exe), stdio: "ignore", windowsHide: true });
  model.once("error", () => console.warn("The local review engine could not start."));
  model.once("exit", code => { if (code && code !== 0) console.warn("The local review engine exited. The film archive is still available."); });
  model.unref();
  const shutdown = () => { if (model.exitCode === null) model.kill(); };
  process.once("exit", shutdown);
  for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.once(signal, () => { shutdown(); process.exit(0); });
}
