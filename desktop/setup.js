(() => {
  const desktop = window.killisDesktop;
  if (!desktop) return;

  const dialog = document.querySelector("#setupDialog");
  const setupButton = document.querySelector("#desktopSetupBtn");
  const missingList = document.querySelector("#setupMissing");
  const status = document.querySelector("#setupStatus");
  const progress = document.querySelector("#setupProgress");
  const approveButton = document.querySelector("#setupApprove");
  const skipButton = document.querySelector("#setupSkip");
  const closeButton = document.querySelector("#setupClose");
  let currentState;

  setupButton.hidden = false;

  function renderState(state) {
    currentState = state;
    missingList.replaceChildren();
    if (state.missing.length) {
      state.missing.forEach((item) => {
        const row = document.createElement("li");
        const name = document.createElement("strong");
        const size = document.createElement("span");
        name.textContent = item.name;
        size.textContent = item.size;
        row.append(name, size);
        missingList.append(row);
      });
    } else {
      const row = document.createElement("li");
      row.textContent = `${state.models.length} local Ollama model(s) available; ${"qwen3.5:4b"} is ready.`;
      missingList.append(row);
    }

    setupButton.textContent = state.modelInstalled && state.ollamaRunning
      ? "Ollama ready"
      : "Set up local AI";
    approveButton.disabled = state.missing.length === 0 && state.ollamaRunning;
  }

  function setBusy(busy) {
    approveButton.disabled =
      busy || !currentState || (!currentState.missing.length && currentState.ollamaRunning);
    skipButton.disabled = busy;
    closeButton.disabled = busy;
  }

  function openDialog() {
    if (!dialog.open) dialog.showModal();
  }

  desktop.onSetupProgress((update) => {
    if (update.stage === "complete") {
      status.textContent = update.message;
      progress.value = 100;
      return;
    }
    if (update.stage === "error") {
      status.textContent = update.message;
      return;
    }
    status.textContent = update.message || {
      "downloading-ollama": "Downloading Ollama installer…",
      "installing-ollama": "Installing Ollama…",
      "downloading-model": `Downloading qwen3.5:4b…`,
    }[update.stage] || "Preparing local AI setup…";
    if (Number.isFinite(update.percent)) {
      progress.removeAttribute("indeterminate");
      progress.value = update.percent;
      progress.max = 100;
    } else {
      progress.removeAttribute("value");
    }
  });

  setupButton.addEventListener("click", async () => {
    status.textContent = "Checking Ollama and local models…";
    progress.value = 0;
    openDialog();
    try {
      renderState(await desktop.inspectSetup());
    } catch (error) {
      status.textContent = `Could not check Ollama: ${error.message}`;
    }
  });

  approveButton.addEventListener("click", async () => {
    setBusy(true);
    progress.value = 0;
    status.textContent = "Starting approved setup…";
    try {
      const state = await desktop.approveSetup();
      renderState(state);
      status.textContent = "Setup complete. Your model is ready for local analysis.";
      progress.value = 100;
      if (typeof window.aiList === "function") await window.aiList();
      setTimeout(() => {
        if (dialog.open) dialog.close();
      }, 900);
    } catch (error) {
      status.textContent = `Setup could not finish: ${error.message} You can retry; installed files and completed model layers are reused.`;
      approveButton.textContent = "Retry setup";
    } finally {
      setBusy(false);
    }
  });

  skipButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      renderState(await desktop.skipSetup());
      dialog.close();
    } catch (error) {
      status.textContent = `Could not save setup preference: ${error.message}`;
    } finally {
      setBusy(false);
    }
  });

  closeButton.addEventListener("click", () => dialog.close());

  desktop
    .inspectSetup()
    .then((state) => {
      renderState(state);
      if (state.firstRunRequired) openDialog();
      if (state.ollamaRunning && typeof window.aiList === "function") {
        window.aiList();
      } else if (state.ollamaInstalled && typeof window.aiList === "function") {
        setTimeout(() => window.aiList(), 1200);
      }
    })
    .catch((error) => {
      setupButton.textContent = "Ollama setup unavailable";
      setupButton.title = error.message;
      if (typeof window.aiList === "function") window.aiList();
    });
})();
