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
    // Время с точностью до минуты — для атрибутов в карточке.
    createdAt: new Date(task.createdAt).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }),
    finishedAt: task.finishedAt
      ? new Date(task.finishedAt).toLocaleString('ru-RU', {
          day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit',
        })
      : null,
    // Причина ошибки приходит отдельным полем — показываем её как есть,
    // а не подменяем общим описанием.
    errorMessage: task.errorMessage || null,
    // Причину ошибки показываем в уведомлении, а в описании — общий текст,
    // чтобы не дублировать её дважды.
    description: task.errorMessage
      ? 'Произошла ошибка при обработке документа.'
      : 'Документ загружен для фоновой обработки.',
    status: statusMap[task.status] || 'queued',
    // Извлечённый текст и атрибуты: бэкенд пока их не отдаёт, но как только
    // появятся поля extractedText/text и attributes — карточка их покажет.
    text: task.extractedText ?? task.text ?? null,
    attributes: task.attributes ?? null,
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

// Удаление задачи: DELETE /api/tasks/{id}. Контракт с бэкендом:
// 204 — удалено; 404 — задача уже удалена или не найдена; остальные коды
// считаем ошибкой и показываем её пользователю.
export async function deleteTask(taskId) {
  let response;
  try {
    response = await fetch(`${TASKS_URL}/${taskId}`, { method: 'DELETE' });
  } catch {
    throw new Error('Сервер недоступен. Проверьте, что бэкенд запущен.');
  }

  if (response.status === 404) {
    throw new Error('Документ уже удалён на сервере.');
  }

  if (!response.ok) {
    throw new Error(`Не удалось удалить документ: ${response.status}`);
  }

  return true;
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

  // 202-ответ содержит { id, status } принятой задачи. id нужен вызывающей
  // стороне, чтобы связать локальную копию файла с документом на графе.
  try {
    const data = await response.json();
    return data.id ?? null;
  } catch {
    return null;
  }
}