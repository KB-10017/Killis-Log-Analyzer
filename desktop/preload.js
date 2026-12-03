const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("killisDesktop", {
  inspectSetup: () => ipcRenderer.invoke("setup:inspect"),
  skipSetup: () => ipcRenderer.invoke("setup:skip"),
  approveSetup: () => ipcRenderer.invoke("setup:approve"),
  openExternal: (url) => ipcRenderer.invoke("app:open-external", url),
  onSetupProgress: (callback) => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on("setup:progress", listener);
    return () => ipcRenderer.removeListener("setup:progress", listener);
  },
});
