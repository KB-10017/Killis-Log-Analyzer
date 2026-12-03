const RECOMMENDED_MODEL = "qwen3.5:4b";

function isRecommendedModelInstalled(models) {
  return models.some((name) => name.toLowerCase() === RECOMMENDED_MODEL);
}

function buildSetupState({
  ollamaInstalled,
  ollamaRunning,
  models,
  setupHandled,
}) {
  const modelInstalled = isRecommendedModelInstalled(models);
  const missing = [];
  if (!ollamaInstalled)
    missing.push({ name: "Ollama for Windows", size: "About 1 GB" });
  if (!modelInstalled)
    missing.push({
      name: `${RECOMMENDED_MODEL} (recommended default)`,
      size: "About 3.3 GB",
    });

  return {
    ollamaInstalled,
    ollamaRunning,
    modelInstalled,
    models,
    missing,
    firstRunRequired: !setupHandled && missing.length > 0,
    setupHandled,
  };
}

module.exports = { RECOMMENDED_MODEL, buildSetupState, isRecommendedModelInstalled };
