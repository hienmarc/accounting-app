const { app, BrowserWindow, dialog, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const { spawn } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { createDesktopServer, listenDesktop } = require("./desktop-server.cjs");

const appIcon = path.join(
  __dirname,
  process.platform === "darwin" ? "compta-mac.png" : "compta.png",
);

let backendProcess;
let desktopServer;
let quitting = false;
let appUrl;

app.setAppUserModelId("ca.compta.app");
const ownsSingleInstanceLock = app.requestSingleInstanceLock();

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function backendCommand(port, dataDir) {
  if (app.isPackaged) {
    const binary = path.join(
      process.resourcesPath,
      "compta-api",
      process.platform === "win32" ? "compta-api.exe" : "compta-api",
    );
    return {
      command: binary,
      args: ["--port", String(port), "--data-dir", dataDir],
    };
  }

  const repositoryRoot = path.resolve(__dirname, "../..");
  const backendRoot = path.join(repositoryRoot, "backend");
  const python = path.join(
    backendRoot,
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  return {
    command: python,
    args: ["-m", "app.desktop", "--port", String(port), "--data-dir", dataDir],
    cwd: backendRoot,
  };
}

function backendIsReady(port) {
  return new Promise((resolve) => {
    const request = http.get(
      { hostname: "127.0.0.1", port, path: "/api/health", timeout: 1000 },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (body += chunk));
        response.on("end", () => {
          try {
            resolve(
              response.statusCode === 200 && JSON.parse(body).status === "ok",
            );
          } catch {
            resolve(false);
          }
        });
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

async function startBackend() {
  const port = app.isPackaged
    ? await findFreePort()
    : Number(process.env.COMPTA_API_PORT || 18765);
  const dataDir = path.join(app.getPath("userData"), "data");
  const executable = backendCommand(port, dataDir);

  backendProcess = spawn(executable.command, executable.args, {
    cwd: executable.cwd,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  backendProcess.stdout.on("data", (chunk) =>
    console.log(`[Compta API] ${chunk.toString().trimEnd()}`),
  );
  backendProcess.stderr.on("data", (chunk) =>
    console.error(`[Compta API] ${chunk.toString().trimEnd()}`),
  );

  const exited = new Promise((_, reject) => {
    backendProcess.once("error", reject);
    backendProcess.once("exit", (code) => {
      if (!quitting)
        reject(new Error(`L’API locale s’est arrêtée (code ${code}).`));
    });
  });
  const ready = (async () => {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (await backendIsReady(port)) return port;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("L’API locale n’a pas démarré dans le délai prévu.");
  })();
  return Promise.race([ready, exited]);
}

async function createMainWindow() {
  const window = new BrowserWindow({
    icon: appIcon,
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      plugins: true,
    },
  });
  const allowedOrigin = new URL(appUrl).origin;
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== allowedOrigin) event.preventDefault();
  });
  window.once("ready-to-show", () => window.show());
  await window.loadURL(appUrl);
}

async function startApplication() {
  if (process.platform === "darwin") app.dock.setIcon(appIcon);
  try {
    const backendPort = await startBackend();

    if (app.isPackaged) {
      const appUiDir = path.join(app.getAppPath(), "dist");
      desktopServer = createDesktopServer({ appUiDir, backendPort });
      await listenDesktop(desktopServer);
      appUrl = `http://127.0.0.1:${desktopServer.address().port}`;
      if (process.platform === "win32") {
        autoUpdater.on("error", (error) =>
          console.error("Unable to check for application updates:", error),
        );
        autoUpdater
          .checkForUpdatesAndNotify()
          .catch((error) =>
            console.error("Unable to check for application updates:", error),
          );
      }
    } else {
      appUrl = "http://127.0.0.1:3000";
    }

    await createMainWindow();
  } catch (error) {
    console.error("Unable to start Compta:", error);
    dialog.showErrorBox(
      "Impossible de démarrer Compta",
      error instanceof Error ? error.message : String(error),
    );
    app.quit();
  }
}

if (!ownsSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  app.on("before-quit", () => {
    quitting = true;
    if (desktopServer) desktopServer.close();
    if (backendProcess && !backendProcess.killed) backendProcess.kill();
  });

  app.whenReady().then(startApplication);
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (appUrl && BrowserWindow.getAllWindows().length === 0)
      createMainWindow();
  });
}
