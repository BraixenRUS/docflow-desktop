// Сборка фронтенда для десктопной оболочки:
// запускает production-сборку прототипа и копирует результат в desktop/frontend/.

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const FRONTEND_SRC = path.join(REPO_ROOT, 'prototype', 'document-graph');
const FRONTEND_OUT = path.join(__dirname, 'frontend');

console.log('Сборка фронтенда (npm run build)...');
execSync('npm.cmd run build', { cwd: FRONTEND_SRC, stdio: 'inherit' });

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

if (fs.existsSync(FRONTEND_OUT)) {
  fs.rmSync(FRONTEND_OUT, { recursive: true, force: true });
}
// Ручная рекурсия вместо fs.cpSync: cpSync падает на этом диске (Z:)
copyDir(path.join(FRONTEND_SRC, 'dist'), FRONTEND_OUT);

console.log('Готово: сборка скопирована в', FRONTEND_OUT);
