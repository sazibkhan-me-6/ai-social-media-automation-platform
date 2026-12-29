const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");
const FRONTEND_DIR = path.join(ROOT_DIR, "frontend");
const WEB_URL = process.env.DESKTOP_APP_URL || "http://127.0.0.1:3000";
const API_HEALTH_URL = process.env.DESKTOP_API_HEALTH || "http://127.0.0.1:8000/health";

let mainWindow = null;
let splashWindow = null;
let backendProc = null;
let frontendProc = null;

function checkUrl(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUrl(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await checkUrl(url)) return true;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

function startLocalServicesIfNeeded() {
  const isWin = process.platform === "win32";
  const venvPython = isWin
    ? path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe")
    : path.join(BACKEND_DIR, ".venv", "bin", "python");

  checkUrl(API_HEALTH_URL).then((running) => {
    if (!running) {
      backendProc = spawn(
        venvPython,
        ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
        { cwd: BACKEND_DIR, stdio: "ignore", windowsHide: true }
      );
    }
  });

  checkUrl(WEB_URL).then((running) => {
    if (!running) {
      const npmCmd = isWin ? "npm.cmd" : "npm";
      const script = process.env.ELECTRON_DEV ? "dev" : "start";
      frontendProc = spawn(npmCmd, ["run", script], {
        cwd: FRONTEND_DIR,
        stdio: "ignore",
        windowsHide: true,
        shell: isWin,
      });
    }
  });
}

function createMenu() {
  const template = [
    {
      label: "File",
      submenu: [
        { label: "Reload", accelerator: "CmdOrCtrl+R", click: () => mainWindow?.reload() },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "togglefullscreen" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "resetZoom" },
        { type: "separator" },
        { role: "toggleDevTools" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "API Documentation (Swagger)",
          click: () => shell.openExternal("http://127.0.0.1:8000/docs"),
        },
        {
          label: "About Platform",
          click: () =>
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "AI Social Media Automation Platform",
              message: "AI-Powered Social Media Automation Platform — Desktop Edition v1.0.0",
              detail: "Multi-client social media automation, AI Brain, publishing, inbox, leads, campaigns, research, and analytics.",
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindows() {
  splashWindow = new BrowserWindow({
    width: 480,
    height: 300,
    frame: false,
    resizable: false,
    backgroundColor: "#020617",
    show: true,
  });
  splashWindow.loadFile(path.join(__dirname, "splash.html"));

  startLocalServicesIfNeeded();
  const ready = await waitForUrl(WEB_URL, 60000);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: "AI Social Media Automation Platform",
    backgroundColor: "#020617",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  createMenu();

  if (ready) {
    await mainWindow.loadURL(WEB_URL);
  } else {
    await mainWindow.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(
        `<body style="background:#020617;color:#f8fafc;font-family:sans-serif;padding:40px"><h2>Unable to connect to local server</h2><p>Ensure backend (port 8000) and frontend (port 3000) are built and running, then press Ctrl+R.</p></body>`
      )}`
    );
  }

  splashWindow?.close();
  splashWindow = null;
  mainWindow.show();
}

function cleanupProcesses() {
  if (backendProc && !backendProc.killed) {
    try { backendProc.kill(); } catch (_) {}
  }
  if (frontendProc && !frontendProc.killed) {
    try { frontendProc.kill(); } catch (_) {}
  }
}

const portalWindows = new Map();

ipcMain.handle("open-platform-portal", async (_event, { platform, url, workspaceId }) => {
  const key = `${workspaceId || "default"}_${platform}`;
  const existing = portalWindows.get(key);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    return { opened: true, reused: true };
  }

  const portalWin = new BrowserWindow({
    width: 1180,
    height: 820,
    title: `${String(platform).toUpperCase()} — Social Login Portal (Workspace #${workspaceId || "All"})`,
    backgroundColor: "#020617",
    webPreferences: {
      partition: `persist:portal_${key}`,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  portalWin.setMenu(
    Menu.buildFromTemplate([
      {
        label: "Software Access",
        submenu: [
          {
            label: "Grant Account Access to Software",
            click: () => {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.focus();
              }
            },
          },
          { label: "Reload Portal", accelerator: "CmdOrCtrl+R", click: () => portalWin.reload() },
          { type: "separator" },
          { role: "close" },
        ],
      },
    ])
  );

  portalWin.webContents.on("did-navigate", (_navEvent, navUrl) => {
    const lower = String(navUrl || "").toLowerCase();
    const isLoginPage =
      lower.includes("/login") ||
      lower.includes("servicelogin") ||
      lower.includes("/flow/login") ||
      lower.includes("/accounts/login");
    if (!isLoginPage && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("portal-login-detected", {
        platform,
        workspaceId: workspaceId || "default",
        url: navUrl,
      });
    }
  });

  portalWin.on("closed", () => {
    portalWindows.delete(key);
  });

  portalWindows.set(key, portalWin);
  await portalWin.loadURL(url);
  return { opened: true, reused: false };
});

app.whenReady().then(createWindows);

app.on("window-all-closed", () => {
  cleanupProcesses();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", cleanupProcesses);
