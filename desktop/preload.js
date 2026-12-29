const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isDesktop: true,
  platform: process.platform,
  version: "1.0.0",
  openPlatformPortal: (platform, url, workspaceId) =>
    ipcRenderer.invoke("open-platform-portal", { platform, url, workspaceId }),
  onPortalLoginDetected: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("portal-login-detected", handler);
    return () => ipcRenderer.removeListener("portal-login-detected", handler);
  },
});


