const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
} = require("electron");
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const {
  RECOMMENDED_MODEL,
  buildSetupState,
  isRecommendedModelInstalled,
} = require("./setup-state");

const ROOT = path.resolve(__dirname, "..");
const MODEL = RECOMMENDED_MODEL;
const OLLAMA_URL = "http://127.0.0.1:11434";
const OLLAMA_SETUP_URL = "https://ollama.com/download/OllamaSetup.exe";
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

let mainWindow;
let assetServer;
let assetOrigin;
let ollamaProcess;
let setupPromise;

function isWithinRoot(target) {
  return target === ROOT || target.startsWith(ROOT + path.sep);
}

function startAssetServer() {
  return new Promise((resolve, reject) => {
    assetServer = http.createServer((request, response) => {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { Allow: "GET, HEAD" });
        response.end();
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url, assetOrigin).pathname);
      } catch {
        response.writeHead(400);
        response.end();
        return;
      }

      const target = path.resolve(ROOT, "." + pathname);
      if (!isWithinRoot(target)) {
        response.writeHead(403);
        response.end();
        return;
      }
      fs.stat(target, (error, stat) => {
        if (error || !stat.isFile()) {
          response.writeHead(404);
          response.end("Not found");
          return;
        }
        response.writeHead(200, {
          "Cache-Control": "no-store",
          "Content-Length": stat.size,
          "Content-Type": MIME_TYPES[path.extname(target).toLowerCase()] || "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        if (request.method === "HEAD") {
          response.end();
          return;
        }
        fs.createReadStream(target).pipe(response);
      });
    });

    assetServer.once("error", reject);
    assetServer.listen(0, "127.0.0.1", () => {
      assetOrigin = `http://127.0.0.1:${assetServer.address().port}`;
      resolve();
    });
  });
}

function runCommand(executable, args, options) {
  return new Promise((resolve, reject) => {
    execFile(executable, args, options, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

async function ollamaExecutable() {
  const candidates = [];
  try {
    candidates.push(
      ...(await runCommand("where.exe", ["ollama"], {
        encoding: "utf8",
        timeout: 3000,
        windowsHide: true,
      })
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .filter(Boolean)),
    );
  } catch {
    // Ollama may be installed outside PATH.
  }
  if (process.env.LOCALAPPDATA)
    candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe"));
  if (process.env.ProgramFiles)
    candidates.push(path.join(process.env.ProgramFiles, "Ollama", "ollama.exe"));
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

async function getApiModels() {
  const response = await fetch(`${OLLAMA_URL}/api/tags`, {
    signal: AbortSignal.timeout(1200),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
  const body = await response.json();
  return (body.models || []).map((model) => model.name).filter(Boolean);
}

async function getCliModels(executable) {
  try {
    const output = await runCommand(executable, ["list"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    return output
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((name) => name && name.includes(":"));
  } catch {
    return [];
  }
}

function sendProgress(update) {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send("setup:progress", update);
}

function markerPath() {
  return path.join(app.getPath("userData"), "first-run-complete.json");
}

function hasHandledSetup() {
  try {
    return fs.existsSync(markerPath());
  } catch {
    return false;
  }
}

function markSetupHandled() {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(markerPath(), JSON.stringify({ handledAt: new Date().toISOString() }));
}

async function isOllamaRunning() {
  try {
    await getApiModels();
    return true;
  } catch {
    return false;
  }
}

function startOllamaService(executable) {
  if (ollamaProcess && !ollamaProcess.killed && ollamaProcess.exitCode === null)
    return;
  const child = spawn(executable, ["serve"], {
    detached: true,
    env: { ...process.env, OLLAMA_HOST: "127.0.0.1:11434" },
    stdio: "ignore",
    windowsHide: true,
  });
  child.once("error", (error) => {
    sendProgress({ stage: "error", message: `Could not start Ollama: ${error.message}` });
    if (ollamaProcess === child) ollamaProcess = null;
  });
  child.once("exit", () => {
    if (ollamaProcess === child) ollamaProcess = null;
  });
  child.unref();
  ollamaProcess = child;
}

async function waitForOllama(executable, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      await getApiModels();
      return;
    } catch (error) {
      lastError = error;
      if (executable && (!ollamaProcess || ollamaProcess.killed))
        startOllamaService(executable);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error(
    `Ollama did not start. Check the Ollama app and retry. ${lastError ? lastError.message : ""}`.trim(),
  );
}

async function inspectSetup() {
  let executable = await ollamaExecutable();
  let models = [];
  let running = false;
  try {
    models = await getApiModels();
    running = true;
  } catch {
    // Fall back to the local CLI if the Ollama service has not started yet.
  }
  if (!running && executable) {
    models = await getCliModels(executable);
    startOllamaService(executable);
    try {
      await waitForOllama(executable, 5000);
      running = true;
      models = await getApiModels();
    } catch {
      // The setup screen can still offer recovery if the local service is unavailable.
    }
  }

  const installed = Boolean(executable || running);
  let handled = hasHandledSetup();
  if (installed && isRecommendedModelInstalled(models) && !handled) {
    markSetupHandled();
    handled = true;
  }
  return buildSetupState({
    ollamaInstalled: installed,
    ollamaRunning: running,
    models,
    setupHandled: handled,
  });
}

function reportDownloadProgress(received, total) {
  sendProgress({
    stage: "downloading-ollama",
    received,
    total,
    percent: total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : null,
  });
}

function downloadInstaller(destination) {
  if (fs.existsSync(destination) && fs.statSync(destination).size > 0)
    return Promise.resolve();

  const partial = destination + ".download";
  return downloadFromUrl(new URL(OLLAMA_SETUP_URL), destination, partial).catch(
    (error) => {
      try {
        fs.unlinkSync(partial);
      } catch {
        // A missing partial download needs no cleanup.
      }
      throw error;
    },
  );
}

function downloadFromUrl(url, destination, partial, redirects = 0) {
  if (redirects > 5) return Promise.reject(new Error("Too many installer redirects."));
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        const next = new URL(response.headers.location, url);
        if (next.protocol !== "https:") {
          reject(new Error("Ollama installer redirected to an insecure download."));
          return;
        }
        downloadFromUrl(next, destination, partial, redirects + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Ollama installer download failed (HTTP ${response.statusCode}).`));
        return;
      }
      const total = Number(response.headers["content-length"]) || 0;
      let received = 0;
      const output = fs.createWriteStream(partial);
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        output.destroy();
        response.destroy();
        reject(error);
      };
      response.on("data", (chunk) => {
        received += chunk.length;
        reportDownloadProgress(received, total);
      });
      response.pipe(output);
      output.once("finish", () => {
        output.close(() => {
          try {
            fs.renameSync(partial, destination);
            settled = true;
            resolve();
          } catch (error) {
            fail(error);
          }
        });
      });
      output.once("error", fail);
      response.once("error", fail);
    });
    request.once("error", reject);
  });
}

function runInstaller(installer) {
  return new Promise((resolve, reject) => {
    sendProgress({
      stage: "installing-ollama",
      message: "Complete the Ollama installer window, then setup will continue.",
    });
    const child = spawn(installer, [], { stdio: "ignore", windowsHide: false });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Ollama installer exited with code ${code}. Retry setup after installation.`));
    });
  });
}

function parseOllamaProgress(line) {
  try {
    const value = JSON.parse(line);
    const total = Number(value.total) || 0;
    const completed = Number(value.completed) || 0;
    sendProgress({
      stage: "downloading-model",
      message: value.status || "Downloading model layers…",
      percent: total > 0 ? Math.min(100, Math.floor((completed / total) * 100)) : null,
      completed,
      total,
    });
  } catch {
    if (line.trim())
      sendProgress({ stage: "downloading-model", message: line.trim(), percent: null });
  }
}

function pullWithCli(executable) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["pull", MODEL], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    const consume = (chunk) => {
      output += chunk.toString();
      const lines = output.split(/[\r\n]+/);
      output = lines.pop() || "";
      lines.forEach(parseOllamaProgress);
    };
    child.stdout.on("data", consume);
    child.stderr.on("data", consume);
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Ollama model download failed (exit ${code}). ${output.trim()}`.trim()));
    });
  });
}

async function pullWithApi() {
  const response = await fetch(`${OLLAMA_URL}/api/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: MODEL, stream: true }),
  });
  if (!response.ok) throw new Error(`Ollama model download failed (HTTP ${response.status}).`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  while (true) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || "";
    lines.forEach(parseOllamaProgress);
    if (done) break;
  }
  if (pending) parseOllamaProgress(pending);
}

async function approveAndInstall() {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    let executable = await ollamaExecutable();
    if (!executable && !(await isOllamaRunning())) {
      const installer = path.join(app.getPath("userData"), "OllamaSetup.exe");
      fs.mkdirSync(path.dirname(installer), { recursive: true });
      sendProgress({ stage: "downloading-ollama", message: "Downloading Ollama installer…" });
      await downloadInstaller(installer);
      await runInstaller(installer);
      try {
        fs.unlinkSync(installer);
      } catch {
        // Keep a successfully downloaded installer if cleanup is temporarily blocked.
      }
      executable = await ollamaExecutable();
      if (!executable) throw new Error("Ollama installer completed but ollama.exe was not found. Restart and retry setup.");
    }

    if (!(await isOllamaRunning())) {
      if (!executable) throw new Error("Ollama is installed but its local service is unavailable. Start Ollama and retry.");
      startOllamaService(executable);
      await waitForOllama(executable, 120000);
    }

    let models = await getApiModels();
    if (!isRecommendedModelInstalled(models)) {
      sendProgress({ stage: "downloading-model", message: `Preparing ${MODEL}…`, percent: 0 });
      if (executable) await pullWithCli(executable);
      else await pullWithApi();
      models = await getApiModels();
      if (!isRecommendedModelInstalled(models))
        throw new Error(`${MODEL} download finished, but Ollama did not report the model as installed. Retry setup.`);
    }

    markSetupHandled();
    sendProgress({ stage: "complete", message: `${MODEL} is ready.` });
    return inspectSetup();
  })();
  try {
    return await setupPromise;
  } finally {
    setupPromise = null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    title: "Killis Log Analyzer",
    icon: path.join(ROOT, "assets", "killis.ico"),
    backgroundColor: "#0b1422",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== assetOrigin + "/" && !url.startsWith(assetOrigin + "/"))
      event.preventDefault();
  });
  mainWindow.loadURL(assetOrigin + "/index.html");
}

ipcMain.handle("setup:inspect", inspectSetup);
ipcMain.handle("setup:skip", () => {
  markSetupHandled();
  return inspectSetup();
});
ipcMain.handle("setup:approve", approveAndInstall);
ipcMain.handle("app:open-external", (_event, url) => {
  if (typeof url === "string" && url.startsWith("https://"))
    return shell.openExternal(url);
});

app.whenReady().then(async () => {
  await startAssetServer();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (assetServer) assetServer.close();
});
