# README — Фоновая обработка документов (DocFlow.Api)

Минимальный бэкенд на ASP.NET Core (.NET 10): очередь обработки файлов + эндпоинт опроса статуса. Без БД, без внешних брокеров, без сторонних пакетов.

---

## Архитектура

| Компонент | Реализация |
|---|---|
| Очередь | `System.Threading.Channels.Channel` (in-memory) |
| Хранилище статусов | `ConcurrentDictionary<Guid, DocumentTask>` |
| Воркер | `BackgroundService`, обрабатывает строго по одному |
| Mock-обработка | `Task.Delay(10s)` |

---

## Что здесь имитация (важно для честного статуса функций)

- **Обработка документа** — фиксированная задержка `Task.Delay(10s)`, реального анализа содержимого файла нет.
- **Тип документа** (`DocumentType`) — определяется по имени файла в `TaskQueue.InferType` (ключевые слова: «договор», «акт», «счёт» и т.д.), а не по содержимому.
- **Связи между документами** (`DocumentLink`, эндпоинт `GET /api/links`) — воркер `Worker.FindLinks` ищет общие числовые токены (длина ≥2 цифр) в именах файлов и создаёт связи вида «Совпадение номера». Это детерминированная имитация, не настоящий анализ связей.

**Статусы:** `Queued` → `Running` → `Done` / `Error`

---

## Структура

```text
DocFlow.Api/
├── DocFlow.Api.csproj
├── Program.cs
├── Models/DocumentTask.cs
├── Models/DocumentLink.cs
├── Services/TaskQueue.cs      # очередь + хранилище + связи + InferType
├── Services/Worker.cs         # фоновый воркер + FindLinks (имитация)
└── Controllers/
    ├── TasksController.cs     # POST /api/tasks, GET /api/tasks
    └── GraphController.cs     # GET /api/links
