const TASKS_URL = '/api/tasks';
const LINKS_URL = '/api/links';

const statusMap = {
  Queued: 'queued',
  Running: 'processing',
  Done: 'completed',
  Error: 'error',
};

export async function fetchTasks() {
  const response = await fetch(TASKS_URL);

  if (!response.ok) {
    throw new Error(`Ошибка API: ${response.status}`);
  }

  const tasks = await response.json();

  return tasks.map((task) => ({
    id: `api-${task.id}`,
    taskId: task.id,
    label: task.fileName,
    // Тип приходит с бэкенда; он определяется эвристикой по имени файла
    // (имитация классификации — см. TaskQueue.InferType).
    type: task.documentType || 'Другой',
    date: new Date(task.createdAt).toLocaleDateString('ru-RU'),
    description: task.errorMessage || 'Документ загружен для фоновой обработки.',
    status: statusMap[task.status] || 'queued',
    source: 'api',
  }));
}

// Связи между документами. Сейчас бэкенд создаёт их эвристикой
// по именам файлов — это имитация, см. Worker.FindLinks.
export async function fetchLinks() {
  const response = await fetch(LINKS_URL);

  if (!response.ok) {
    throw new Error(`Ошибка API: ${response.status}`);
  }

  const links = await response.json();

  return links.map((link) => ({
    id: `link-${link.id}`,
    source: `api-${link.sourceTaskId}`,
    target: `api-${link.targetTaskId}`,
    label: link.kind,
  }));
}

// Загрузка одного файла на сервер: POST /api/tasks (multipart, поле "file").
// Контракт с бэкендом: 202 — файл принят в очередь; 400 — ошибка с причиной
// в JSON-поле message (её и показываем пользователю).
export async function uploadFile(file) {
  const formData = new FormData();
  formData.append('file', file);

  let response;
  try {
    response = await fetch(TASKS_URL, {
      method: 'POST',
      body: formData,
    });
  } catch {
    // Сеть/сервер недоступны — fetch бросает исключение.
    throw new Error('Сервер недоступен. Проверьте, что бэкенд запущен.');
  }

  if (!response.ok) {
    let message = `Ошибка загрузки: ${response.status}`;
    try {
      const data = await response.json();
      if (data.message) message = data.message;
    } catch {
      // ответ без тела — оставляем сообщение по коду статуса
    }
    throw new Error(message);
  }
}