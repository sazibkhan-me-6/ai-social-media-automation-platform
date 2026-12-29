const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isDesktop: true,
  platform: process.platform,
  version: "1.0.0",
  openPlatformPortal: (platform, url, workspaceId) =>
    ipcRenderer.invoke("open-platform-portal", { platform, url, workspaceId }),
});

