// Job Desk (based on career-ops): opens the career-ops web dashboard in its own window.
//
// It does not bundle the site. It finds the career-ops checkout, builds web/ when
// the build is missing or older than the source, starts `web/server.mjs start` on
// a free loopback port with the system Node, and shows that page. Closing the
// window stops the server. The data root is whatever the checkout's
// .career-ops-data marker says, same as the CLI.
const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");

const MIN_NODE_MAJOR = 22;
let server = null;
let mainWindow = null;
let splash = null;
let quitting = false;
let appOrigin = null;
const GUIDE_URL = "https://github.com/akashsaladi/career-ops/blob/main/desktop/README.md";

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = mainWindow || splash;
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

// ---------- where things are ----------

function configFile() {
  return path.join(app.getPath("userData"), "config.json");
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configFile(), "utf8"));
  } catch {
    return {};
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2));
}

function isCheckout(dir) {
  return Boolean(dir) && fs.existsSync(path.join(dir, "web", "server.mjs")) && fs.existsSync(path.join(dir, "path-resolver.mjs"));
}

// Env var, then the saved choice, then the checkout this app was built from,
// then the folder above desktop/ when run with `npm start`, then ~/career-ops
// (where setup.ps1 clones it).
function findCheckout() {
  const candidates = [process.env.CAREER_OPS_CHECKOUT, readConfig().checkout];
  try {
    candidates.push(JSON.parse(fs.readFileSync(path.join(__dirname, "checkout.json"), "utf8")).checkout);
  } catch {
    // Not a packaged build.
  }
  candidates.push(path.resolve(__dirname, ".."), path.join(os.homedir(), "career-ops"));
  return candidates.find(isCheckout) || null;
}

async function askForCheckout() {
  const res = await dialog.showOpenDialog({
    title: "Where is your career-ops folder?",
    message: "Pick the career-ops folder (the one that has web/ and cv.md or people/ in it).",
    properties: ["openDirectory"],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const dir = res.filePaths[0];
  if (!isCheckout(dir)) {
    await dialog.showMessageBox({ type: "error", message: "That folder is not a career-ops checkout.", detail: dir });
    return null;
  }
  writeConfig({ ...readConfig(), checkout: dir });
  return dir;
}

function findNode() {
  const which = process.platform === "win32" ? "where" : "which";
  const out = spawnSync(which, ["node"], { encoding: "utf8", windowsHide: true });
  const nodePath = out.status === 0 ? out.stdout.split(/\r?\n/).find(Boolean)?.trim() : null;
  if (!nodePath) return { error: "Node.js was not found. Install Node.js 22 or newer from nodejs.org, then open the app again." };
  const ver = spawnSync(nodePath, ["-v"], { encoding: "utf8", windowsHide: true }).stdout?.trim() || "";
  const major = Number(ver.replace(/^v/, "").split(".")[0]);
  if (!(major >= MIN_NODE_MAJOR)) return { error: `career-ops needs Node.js ${MIN_NODE_MAJOR} or newer, and this computer has ${ver || "an unknown version"}.` };
  return { nodePath };
}

// ---------- build ----------

// Newest change time under the folders that go into the build.
function newestSourceTime(webDir) {
  let newest = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  walk(path.join(webDir, "src"));
  for (const f of ["package-lock.json", "next.config.mjs", "server.mjs"]) {
    try {
      newest = Math.max(newest, fs.statSync(path.join(webDir, f)).mtimeMs);
    } catch {
      // Missing file: nothing to compare.
    }
  }
  return newest;
}

const STAMP = "desktop-build-stamp.json";

function buildIsCurrent(webDir) {
  const buildId = path.join(webDir, ".next", "BUILD_ID");
  if (!fs.existsSync(buildId)) return false;
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(webDir, ".next", STAMP), "utf8"));
    return stamp.source >= newestSourceTime(webDir);
  } catch {
    return false;
  }
}

function logFile() {
  const dir = path.join(app.getPath("userData"), "logs");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "server.log");
}

function run(nodePath, args, cwd, log) {
  return new Promise((resolve) => {
    const child = spawn(nodePath, args, { cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, windowsHide: true });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("error", (err) => {
      log.write(`\n${err.stack || err}\n`);
      resolve(1);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

function npmCli(nodePath) {
  // npm ships next to node; running its JS entry avoids needing a shell for npm.cmd.
  const candidates = [
    path.join(path.dirname(nodePath), "node_modules", "npm", "bin", "npm-cli.js"),
    path.join(path.dirname(nodePath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function prepare(checkout, nodePath, log) {
  const webDir = path.join(checkout, "web");
  if (!fs.existsSync(path.join(webDir, "node_modules", "next", "package.json"))) {
    status("Installing the website's packages (first start only, a few minutes)…");
    const npm = npmCli(nodePath);
    if (!npm) throw new Error("npm was not found next to Node.js, so web/ packages could not be installed. Run `npm --prefix web ci` in the career-ops folder once.");
    if ((await run(nodePath, [npm, "ci"], webDir, log)) !== 0) throw new Error("Installing web/ packages failed.");
  }
  if (!buildIsCurrent(webDir)) {
    status("Preparing the app after an update (a minute or two)…");
    const source = newestSourceTime(webDir);
    const req = createRequire(path.join(webDir, "package.json"));
    const manifest = req.resolve("next/package.json");
    const nextBin = path.join(path.dirname(manifest), req(manifest).bin.next);
    if ((await run(nodePath, [nextBin, "build"], webDir, log)) !== 0) throw new Error("Building the website failed.");
    fs.writeFileSync(path.join(webDir, ".next", STAMP), JSON.stringify({ source, builtAt: new Date().toISOString() }));
  }
}

// ---------- server ----------

function freePort(preferred) {
  const tryPort = (port) =>
    new Promise((resolve) => {
      const srv = net.createServer();
      srv.once("error", () => resolve(null));
      srv.listen(port, "127.0.0.1", () => {
        const { port: got } = srv.address();
        srv.close(() => resolve(got));
      });
    });
  return tryPort(preferred).then((p) => p ?? tryPort(0));
}

function waitForServer(url, child, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (child.exitCode !== null) return reject(new Error("The website stopped while starting."));
      if (Date.now() - started > timeoutMs) return reject(new Error("The website took too long to start."));
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) resolve();
        else setTimeout(poll, 500);
      });
      req.setTimeout(3000, () => req.destroy());
      req.on("error", () => setTimeout(poll, 500));
    };
    poll();
  });
}

function startServer(checkout, nodePath, port, log) {
  const webDir = path.join(checkout, "web");
  // The marker decides the person; an inherited data root would pin it.
  const env = { ...process.env, PORT: String(port), NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  delete env.CAREER_OPS_ROOT;
  delete env.CAREER_OPS_DATA_DIR;
  const child = spawn(nodePath, [path.join(webDir, "server.mjs"), "start", "-p", String(port)], {
    cwd: webDir,
    env,
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  return child;
}

function stopServer() {
  if (!server || server.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill("SIGTERM");
    }
  }
}

// ---------- windows ----------

const ICON = path.join(__dirname, "build", "icon.png");

function status(text) {
  if (splash && !splash.isDestroyed()) splash.webContents.executeJavaScript(`setStatus(${JSON.stringify(text)})`).catch(() => {});
}

function openSplash() {
  splash = new BrowserWindow({ width: 460, height: 300, frame: false, resizable: false, show: false, icon: ICON, backgroundColor: "#0b0b0c" });
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.once("ready-to-show", () => splash.show());
}

function isLocal(url, origin) {
  return url === origin || url.startsWith(`${origin}/`);
}

function openMain(origin, startPath) {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Job Desk",
    icon: ICON,
    backgroundColor: "#0b0b0c",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Job postings, company sites and mail links open in the normal browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isLocal(url, origin)) return { action: "allow" };
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isLocal(url, origin)) return;
    event.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  });
  // The site titles itself as career-ops; the window keeps this app's name.
  mainWindow.on("page-title-updated", (event) => event.preventDefault());
  mainWindow.once("ready-to-show", () => {
    if (splash && !splash.isDestroyed()) splash.destroy();
    mainWindow.show();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.loadURL(origin + (startPath || ""));
}

function showGuide() {
  if (mainWindow && appOrigin) mainWindow.loadURL(`${appOrigin}/getting-started`);
}

async function fail(message, log) {
  const logPath = log?.path;
  // Hide, not destroy: with no window left the app would quit under the dialog.
  if (splash && !splash.isDestroyed()) splash.hide();
  const { response } = await dialog.showMessageBox({
    type: "error",
    title: "Job Desk",
    message,
    detail: logPath ? `Details are in ${logPath}` : undefined,
    buttons: logPath ? ["Close", "Open log"] : ["Close"],
  });
  if (response === 1 && logPath) await shell.openPath(logPath);
  app.quit();
}

async function main() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "App", submenu: [{ role: "reload" }, { role: "forceReload" }, { type: "separator" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "resetZoom" }, { type: "separator" }, { role: "togglefullscreen" }, { role: "quit" }] },
      { role: "editMenu" },
      {
        label: "Help",
        submenu: [
          { label: "Getting started", accelerator: "F1", click: showGuide },
          { label: "Troubleshooting (online guide)", click: () => shell.openExternal(`${GUIDE_URL}#if-something-goes-wrong`) },
          { type: "separator" },
          { label: "Change career-ops folder…", click: async () => { if (await askForCheckout()) { app.relaunch(); app.quit(); } } },
          { label: "Open server log", click: () => shell.openPath(logFile()) },
          { role: "toggleDevTools" },
        ],
      },
    ]),
  );
  openSplash();

  let checkout = findCheckout();
  if (!checkout) checkout = await askForCheckout();
  if (!checkout) return app.quit();

  const node = findNode();
  if (node.error) return fail(node.error);

  const log = fs.createWriteStream(logFile(), { flags: "w" });
  log.write(`Job Desk ${app.getVersion()} — checkout ${checkout}\n`);
  try {
    status("Checking the app…");
    await prepare(checkout, node.nodePath, log);
    status("Starting…");
    const port = await freePort(3210);
    server = startServer(checkout, node.nodePath, port, log);
    server.on("exit", (code) => {
      if (!quitting) fail(`The site stopped unexpectedly (code ${code}).`, log);
    });
    const origin = `http://127.0.0.1:${port}`;
    await waitForServer(origin, server, 120000);
    appOrigin = origin;
    // The first launch opens the beginner guide; after that, the usual home.
    const cfg = readConfig();
    openMain(origin, cfg.welcomed ? "" : "/getting-started");
    if (!cfg.welcomed) writeConfig({ ...cfg, welcomed: true });
  } catch (err) {
    return fail(err.message || String(err), log);
  }
}

app.whenReady().then(main);
app.on("window-all-closed", () => {
  if (!splash || splash.isDestroyed()) app.quit();
});
app.on("before-quit", () => {
  quitting = true;
  stopServer();
});
process.on("exit", stopServer);
