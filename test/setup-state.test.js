const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildSetupState,
  isRecommendedModelInstalled,
} = require("../desktop/setup-state");

test("installed Ollama and the recommended model require no first-run download", () => {
  const state = buildSetupState({
    ollamaInstalled: true,
    ollamaRunning: true,
    models: ["qwen3.5:4b", "mistral:latest"],
    setupHandled: false,
  });

  assert.equal(state.firstRunRequired, false);
  assert.deepEqual(state.missing, []);
});

test("a different Qwen tag does not satisfy the recommended model requirement", () => {
  const state = buildSetupState({
    ollamaInstalled: true,
    ollamaRunning: true,
    models: ["qwen3.5:8b"],
    setupHandled: false,
  });

  assert.equal(state.modelInstalled, false);
  assert.equal(state.firstRunRequired, true);
  assert.match(state.missing[0].name, /qwen3\.5:4b/);
});

test("a missing first-run setup lists Ollama and its required default model", () => {
  const state = buildSetupState({
    ollamaInstalled: false,
    ollamaRunning: false,
    models: [],
    setupHandled: false,
  });

  assert.equal(state.firstRunRequired, true);
  assert.deepEqual(
    state.missing.map((item) => item.name),
    ["Ollama for Windows", "qwen3.5:4b (recommended default)"],
  );
  assert.equal(
    buildSetupState({
      ollamaInstalled: false,
      ollamaRunning: false,
      models: [],
      setupHandled: true,
    }).firstRunRequired,
    false,
  );
});

test("model tag lookup is case-insensitive but requires the exact tag", () => {
  assert.equal(isRecommendedModelInstalled(["QWEN3.5:4B"]), true);
  assert.equal(isRecommendedModelInstalled(["qwen3.5:4b-instruct"]), false);
});
