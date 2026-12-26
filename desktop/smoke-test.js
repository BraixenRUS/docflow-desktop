// Смоук-тест десктопной оболочки без GUI:
// поднимает сервер статики, запрашивает index.html и завершается.

const { createStaticServer } = require('./server');
const path = require('path');
const http = require('http');

const PORT = 4174;
const root = path.join(__dirname, 'frontend');
if (!require('fs').existsSync(path.join(root, 'index.html'))) {
  console.error('Сборка фронтенда не найдена. Сначала выполните: npm run build:frontend');
  process.exit(1);
}

const server = createStaticServer(root, PORT);

http.get(`http://127.0.0.1:${PORT}/`, (res) => {
  let body = '';
  res.on('data', (chunk) => { body += chunk; });
  res.on('end', () => {
    const ok = res.statusCode === 200 && body.includes('<div id="root"') || body.includes('id="root"');
    console.log(ok ? 'СМОК-ТЕСТ ПРОЙДЕН: сервер статики раздаёт index.html' : 'СМОК-ТЕСТ ПРОВАЛЕН: неожиданный ответ');
    server.close();
    process.exit(ok ? 0 : 1);
  });
}).on('error', (err) => {
  console.error('СМОК-ТЕСТ ПРОВАЛЕН:', err.message);
  server.close();
  process.exit(1);
});
