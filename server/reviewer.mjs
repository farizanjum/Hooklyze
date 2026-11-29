import { retrieveArchiveEvidence } from "./reference-store.mjs";
import { independentProvider, localEngine, provider, status } from "./model.mjs";
import { reviewWithEngine } from "./review-core.mjs";
export { ReviewError, provider, status } from "./model.mjs";

export async function generateReview(hook, library, signal, engine = provider(), product = null, options = {}) {
  const settings = selected => ({ retrieveEvidence: retrieveArchiveEvidence, defenderEngine: independentProvider(selected), ...options });
  try { return await reviewWithEngine(hook, product, signal, engine, settings(engine)); }
  catch (error) {
    if (hook || engine.name !== "Qwen on Groq" || error.status !== 429 || signal.aborted || !(await status(localEngine)).connected) throw error;
    return reviewWithEngine("", product, signal, localEngine, settings(localEngine));
  }
}
