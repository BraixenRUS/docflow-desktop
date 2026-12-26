// Локальный HTTP-сервер статики для десктопной оболочки DocFlow.
// Раздаёт production-сборку фронтенда (папка frontend/) на 127.0.0.1,
// а также проксирует запросы /api/* на бэкенд (127.0.0.1:5000).

const http = require('http');
const fs = require('fs');
const path = require('path');

const BACKEND_HOST = '127.0.0.1';
const BACKEND_PORT = 5000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json'
};

function proxyToBackend(req, res) {
  const proxyReq = http.request(
    {
      hostname: BACKEND_HOST,
      port: BACKEND_PORT,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        host: `${BACKEND_HOST}:${BACKEND_PORT}`
      }
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      error: 'Backend unavailable',
      details: err.message
    }));
  });

  req.pipe(proxyReq);
}

function createStaticServer(rootDir, port) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

    // Проксируем все запросы к API на бэкенд
    if (urlPath === '/api' || urlPath.startsWith('/api/')) {
      proxyToBackend(req, res);
      return;
    }

    let filePath = path.normalize(path.join(rootDir, urlPath));

    // Защита от выхода за пределы корня (path traversal)
    if (!filePath.startsWith(path.resolve(rootDir))) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Доступ запрещён');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA-фолбэк: неизвестный путь отдаём как index.html
      filePath = path.join(rootDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream'
    });
    fs.createReadStream(filePath).pipe(res);
  });

  server.listen(port, '127.0.0.1');
  return server;
}

module.exports = { createStaticServer };