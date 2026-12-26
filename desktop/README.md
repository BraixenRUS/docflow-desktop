# Десктопная оболочка DocFlow (Electron)

Electron-приложение, которое объединяет фронтенд и бэкенд в одно десктопное окно:

1. раздаёт production-сборку фронтенда через локальный сервер статики (`127.0.0.1:4173`);
2. запускает бэкенд `DocFlow.Api.exe` (порт 5000) и ждёт его готовности;
3. при закрытии окна останавливает бэкенд.

## Быстрый запуск

```powershell
cd desktop
npm install
npm run build:frontend   # собирает фронтенд и копирует его в desktop/frontend/
npm start                # открывает десктопное окно
```

Если бэкенд не найден, приложение всё равно откроется и покажет красное
предупреждение сверху — интерфейс будет виден, но API недоступен.

## Настройка пути к бэкенду

Пути executable'а задаются в `config.json` (относительно корня репозитория,
перебираются по очереди). Типовые варианты после сборки бэкенда:

- `backend/background task architecture/bin/Release/net10.0-windows/DocFlow.Api.exe`
- `backend/background task architecture/bin/Debug/net10.0-windows/DocFlow.Api.exe`

Если exe лежит в другом месте, добавьте путь в список `backendPath`.

## Проверка без GUI

```powershell
npm run build:frontend
npm run smoke            # поднимает сервер статики и проверяет index.html
```