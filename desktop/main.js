// Главный процесс Electron-оболочки DocFlow.
// 1. Поднимает локальный сервер статики (127.0.0.1:4173) с production-сборкой фронтенда.
// 2. Запускает бэкенд DocFlow.Api.exe (путь задаётся в config.json) и ждёт его готовности.
// 3. Открывает окно приложения. При закрытии окна бэкенд останавливается.

const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

const { createStaticServer } = require('./server');

const REPO_ROOT = path.resolve(__dirname, '..');
const STATIC_PORT = 4173;
const BACKEND_PORT = 5000;

let backendProcess = null;

// --- Поиск executable бэкенда ---------------------------------------------

function findBackendExe() {
  const configPath = path.join(__dirname, 'config.json');
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const candidates = Array.isArray(config.backendPath) ? config.backendPath : [config.backendPath];
    for (const candidate of candidates) {
      const abs = path.resolve(REPO_ROOT, candidate);
      if (fs.existsSync(abs)) return abs;
    }
  }
  // Аварийный поиск по типовым папкам сборки бэкенда
  const searchRoots = [
    path.join(REPO_ROOT, 'backend', 'background task architecture')
  ];
  for (const root of searchRoots) {
    if (!fs.existsSync(root)) continue;
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isFile() && entry.name === 'DocFlow.Api.exe') return full;
        if (entry.isDirectory() && !['.git', 'node_modules'].includes(entry.name)) stack.push(full);
      }
    }
  }
  return null;
}

// --- Ожидание готовности бэкенда --------------------------------------------

function waitForBackend(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const probe = () => {
      http.get(`http://127.0.0.1:${BACKEND_PORT}/api/tasks`, () => resolve(true), (err) => {
        if (Date.now() > deadline) { resolve(false); return; }
        setTimeout(probe, 500);
      }).on('error', () => {
        if (Date.now() > deadline) { resolve(false); return; }
        setTimeout(probe, 500);
      });
    };
    probe();
  });
}

// --- Сборка окна -------------------------------------------------------------

function createWindow(frontendDir, backendFound) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'DocFlow — распознавание документов',
    webPreferences: {
      // Оболочке не нужны node-возможности внутри окна: только UI и запросы к API
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  if (!frontendDir || !fs.existsSync(path.join(frontendDir, 'index.html'))) {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<html><body style="font-family:sans-serif;padding:24px">' +
      '<h2>Сборка фронтенда не найдена</h2>' +
      '<p>Сначала выполните <code>npm run build:frontend</code> в папке <code>desktop/</code>.</p>' +
      '</body></html>'
    ));
  } else {
    const warning = backendFound ? '' :
      '<div style="position:fixed;top:0;left:0;right:0;background:#b91c1c;color:#fff;' +
      'padding:8px 16px;text-align:center;z-index:9999">Бэкенд не найден или не запустился — ' +
      'API будет недоступен. Укажите путь к DocFlow.Api.exe в desktop/config.json.</div>';
    win.loadURL(`http://127.0.0.1:${STATIC_PORT}/` + (warning ? '#backend-warning' : ''));
    // Предупреждение вставляем через скрипт, а не через URL-флаг:
    win.webContents.once('did-finish-load', () => {
      if (!backendFound) {
        win.webContents.executeJavaScript(
          'document.body.insertAdjacentHTML("afterbegin", ' + JSON.stringify(warning) + ');'
        );
      }
    });
  }

  return win;
}

// --- Жизненный цикл -----------------------------------------------------------

app.whenReady().then(async () => {
  // Продакшн-сборка фронтенда: сначала desktop/frontend, затем dist прототипа
  const frontendCandidates = [
    path.join(__dirname, 'frontend'),
    path.join(REPO_ROOT, 'prototype', 'document-graph', 'dist')
  ];
  const frontendDir = frontendCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || null;

  const server = createStaticServer(frontendDir || path.join(__dirname, 'frontend'), STATIC_PORT);

  const backendExe = findBackendExe();
  let backendFound = false;
  if (backendExe) {
    backendProcess = spawn(backendExe, [], {
      cwd: path.dirname(backendExe),
      stdio: 'ignore',
      windowsHide: true
    });
    backendFound = await waitForBackend(20000);
    if (!backendFound) {
      backendProcess.kill();
      backendProcess = null;
    }
  }

  const win = createWindow(frontendDir, backendFound);
  win.on('closed', () => {
    if (backendProcess) backendProcess.kill();
    server.close();
    app.quit();
  });
});

app.on('window-all-closed', () => app.quit());
