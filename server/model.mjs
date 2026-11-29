import { setTimeout as delay } from "node:timers/promises";

export class ReviewError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const localEngine = {
    name: "Local Qwen3",
    url: "http://127.0.0.1:4181/v1",
    model: "cold-open-reviewer",
  };

export async function structured(engine, signal, { name, shape, instructions, input, maxTokens }) {
  const reasoningModel = engine.url === "https://api.groq.com/openai/v1" && /^openai\/gpt-oss-/.test(engine.model);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(75_000)]);
  let budget = reasoningModel ? Math.max(1100, maxTokens) : maxTokens;
  const failed = (status, message, category) => Object.assign(new ReviewError(status,message), { stage: name, category });
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await fetch(engine.url + "/chat/completions", {
        method: "POST", signal: deadline,
        headers: { "Content-Type": "application/json", ...(engine.token ? { Authorization: "Bearer " + engine.token } : {}) },
        body: JSON.stringify({
          model: engine.model, temperature: 0.25, max_completion_tokens: budget,
          ...(reasoningModel ? { reasoning_effort: "low" } : {}),
          messages: [{ role: "system", content: instructions }, { role: "user", content: JSON.stringify(input) }],
          response_format: { type: "json_schema", json_schema: { name, strict: true, schema: shape } },
        }),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw failed(503,"The reviewer couldn't connect. Your draft is still here.", deadline.aborted ? "timeout" : "connection");
    }
    const body = await response.json().catch(() => null);
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after"));
      if (attempt === 0 && retry > 0 && retry <= 20) {
        await delay((retry + 0.5) * 1000, undefined, { signal: deadline });
        continue;
      }
      throw failed(429,"The reviewer is busy. Give it a moment and try again.","quota");
    }
    const choice = body?.choices?.[0];
    let parsed;
    if (response.ok && typeof choice?.message?.content === "string" && choice.finish_reason !== "length") {
      try { parsed = JSON.parse(choice.message.content); } catch { /* incomplete provider JSON */ }
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    const formatFailure = response.ok || body?.error?.code === "json_validate_failed";
    if (formatFailure && attempt === 0) {
      // Hidden reasoning consumes the same output budget as the eventual JSON object.
      if (reasoningModel) budget = Math.min(2200, Math.ceil(budget * 1.6));
      continue;
    }
    if (formatFailure) throw failed(502,"The reviewer returned an incomplete set of notes. Try once more.","structured_output");
    throw failed(503,"The reviewer couldn't finish. Give it another try.","provider");
  }
}

export function provider(env = process.env) {
  if (
    env.GROQ_API_KEY?.trim() &&
    env.HOOKLYZE_PROVIDER !== "local"
  ) {
    return {
      name: "Qwen on Groq",
      url: "https://api.groq.com/openai/v1",
      model: "qwen/qwen3.8-27b",
      token: env.GROQ_API_KEY,
    };
  }
  if (
    env.OPENAI_API_KEY?.trim() &&
    env.HOOKLYZE_PROVIDER !== "local"
  ) {
    return {
      name: "OpenAI",
      url: "https://api.openai.com/v1",
      model: env.OPENAI_MODEL || "gpt-4.1-mini",
      token: env.OPENAI_API_KEY,
    };
  }
  return localEngine;
}

export function familyOf(engine) {
  const id = (engine?.model || "").toLowerCase();
  if (/qwen|cold-open-reviewer/.test(id)) return "Qwen";
  if (/gpt-|^o[1-9]/.test(id)) return "GPT";
  if (/llama/.test(id)) return "Llama";
  if (/claude/.test(id)) return "Claude";
  return engine?.family || null;
}

export function independentProvider(primary, env = process.env) {
  if (env.HOOKLYZE_PROVIDER === "local" || !env.GROQ_API_KEY?.trim()) return null;
  const family = familyOf(primary);
  // Keep local-only drafts on the machine. Use the existing server-side Groq account for hosted reviews.
  if (primary.url !== "https://api.groq.com/openai/v1" && primary.url !== "https://api.openai.com/v1") return null;
  if (!family) return null;
  const model = family === "GPT" ? "qwen/qwen3.8-27b" : "openai/gpt-oss-120b";
  return { name: model + " on Groq", url: "https://api.groq.com/openai/v1", model, token: env.GROQ_API_KEY };
}

export async function status(engine = provider()) {
  try {
    const singleModel = engine.name === "OpenAI";
    const path = singleModel
      ? "/models/" + encodeURIComponent(engine.model)
      : "/models";
    const response = await fetch(engine.url + path, {
      signal: AbortSignal.timeout(5000),
      headers: engine.token ? { Authorization: "Bearer " + engine.token } : {},
    });
    const body = response.ok && (await response.json());
    const ready = singleModel
      ? body?.id === engine.model
      : body?.data?.some((model) => model.id === engine.model);
    return { connected: Boolean(ready), provider: engine.name };
  } catch {
    return { connected: false, provider: engine.name };
  }
}
