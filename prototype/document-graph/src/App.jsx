import { useState, useEffect, useRef } from 'react';
import { fetchTasks, fetchLinks, uploadFile, deleteTask } from './api';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './App.css';

// Форматы, которые принимает система (критерии задачи: pdf, docx, jpeg, png).
// Список дублируется в accept у input и в проверке перед отправкой.
const ALLOWED_UPLOAD_EXTENSIONS = ['.pdf', '.docx', '.jpeg', '.jpg', '.png'];
const ACCEPTED_UPLOAD_TYPES = '.pdf,.docx,.jpeg,.jpg,.png';

// Оттенки по макету DocMind: подобраны под белый фон графа.
const typeColors = {
  'Договор': '#7c3aed',
  'Спецификация': '#2563eb',
  'Счёт': '#d97706',
  'Платёжное поручение': '#059669',
  'Накладная': '#ea580c',
  'Акт': '#0d9488',
  'Счёт-фактура': '#db2777',
  'Письмо': '#64748b',
  'Доп. соглашение': '#9333ea',
  'Акт сверки': '#4f46e5',
  'Прочее': '#64748b',
  'Другой': '#64748b',
};

// Статусы соответствуют бэкенду: Queued / Running / Done / Error.
// progress — оценка: бэкенд не отдаёт реальный прогресс обработки.
const stages = {
  queued: { label: 'В очереди', color: '#6b7280', progress: 0 },
  processing: { label: 'В обработке', color: '#2563eb', progress: 50 },
  completed: { label: 'Обработка завершена', color: '#059669', progress: 100 },
  error: { label: 'Ошибка обработки', color: '#dc2626', progress: 0 },
};

// Тестовые документы и связи удалены: граф строится из данных бэкенда
// (GET /api/tasks и GET /api/links).

function DocumentNode({ data, selected }) {
  const stage = stages[data.status] || stages.queued;
  const isActive = data.status === 'processing';

  return (
    <div
      className={`document-node ${selected ? 'document-node-selected' : ''}`}
      style={{ '--node-color': data.color }}
    >
      <Handle type="target" position={Position.Left} />
      <div className="document-node-type">
        <span className="document-node-dot" />
        {data.type}
      </div>
      <div className="document-node-title">{data.label}</div>
      <div className="document-node-date">{data.date}</div>
      <div className="node-status" style={{ color: stage.color }}>
        <span className={`status-dot ${data.status === 'processing' ? 'status-dot-active' : ''}`} />
        {stage.label}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { document: DocumentNode };

// Своя раскладка графа (без библиотек): колонки слева направо по глубине
// связей. Глубина = число шагов от документов, у которых нет входящих
// связей (обход в ширину). Внутри колонки узлы идут сверху вниз.
function computeLayout(documents, links) {
  const knownIds = new Set(documents.map((doc) => doc.id));
  const visibleLinks = links.filter(
    (link) => knownIds.has(link.source) && knownIds.has(link.target)
  );

  const outgoing = {};
  const incoming = {};
  documents.forEach((doc) => {
    outgoing[doc.id] = [];
    incoming[doc.id] = 0;
  });
  visibleLinks.forEach((link) => {
    outgoing[link.source].push(link.target);
    incoming[link.target] += 1;
  });

  const depth = {};
  const visited = new Set();
  const queue = documents
    .filter((doc) => incoming[doc.id] === 0)
    .map((doc) => [doc.id, 0]);

  while (queue.length > 0) {
    const [id, currentDepth] = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);
    depth[id] = Math.max(depth[id] ?? 0, currentDepth);
    outgoing[id].forEach((nextId) => queue.push([nextId, currentDepth + 1]));
  }

  // Документы в циклах связей или без связей — в первую колонку.
  documents.forEach((doc) => {
    if (depth[doc.id] === undefined) depth[doc.id] = 0;
  });

  const byDepth = {};
  documents.forEach((doc) => {
    (byDepth[depth[doc.id]] ??= []).push(doc.id);
  });

  const X_GAP = 360;
  const Y_GAP = 180;
  const positions = {};
  Object.keys(byDepth).forEach((key) => {
    byDepth[key].forEach((id, index) => {
      positions[id] = { x: Number(key) * X_GAP, y: index * Y_GAP };
    });
  });

  return positions;
}

function getProgress(status) {
  return stages[status].progress;
}

// Форматы, оригинал которых можно показать прямо в браузере:
// pdf — через встроенный просмотрщик, изображения — через <img>.
const VIEWABLE_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg'];

function extensionOf(fileName) {
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex === -1 ? '' : fileName.slice(dotIndex).toLowerCase();
}

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [links, setLinks] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [apiError, setApiError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedDate, setSelectedDate] = useState('all');
  const [uploadError, setUploadError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  // Сообщения удаления документа: успех или ошибка (404, сервер недоступен).
  const [deleteError, setDeleteError] = useState('');
  const [deleteMessage, setDeleteMessage] = useState('');
  // Очередь последней пачки загруженных файлов: имя + исход отправки.
  // Показываем названия, пока документы не появились в общем списке.
  const [uploadQueue, setUploadQueue] = useState([]);
  const fileInputRef = useRef(null);
  // Оригиналы файлов, загруженных в этой сессии: бэкенд-макет файлы не
  // хранит и не отдаёт, поэтому держим копию в браузере и связываем её
  // с задачей по id, который вернул POST /api/tasks. Ключ — document.id
  // («api-<taskId>»), значение — object URL для встроенного просмотра.
  const originalsRef = useRef(new Map());

  useEffect(() => {
    let active = true;

    const loadData = async () => {
      try {
        const tasks = await fetchTasks();
        const graphLinks = await fetchLinks();

        if (active) {
          setDocuments(tasks);
          setLinks(graphLinks);
          setApiError('');
        }
      } catch (error) {
        if (active) {
          setApiError('Не удалось получить данные с сервера. Попробуйте позже.');
          console.error(error);
        }
      }
    };

    loadData();

    // Опрос обновляет статусы и связи после обработки новых файлов.
    const interval = setInterval(loadData, 3000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Загрузка одного или нескольких файлов. Каждый файл отправляется
  // отдельно и не блокирует работу с приложением: статусы документов
  // обновляются фоновым опросом каждые 3 секунды.
  const handleUpload = async (event) => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (files.length === 0) return;

    setUploadMessage('');
    setUploadError('');
    setUploadQueue(
      files.map((file) => ({ name: file.name, status: 'uploading', message: '' }))
    );

    const results = await Promise.all(
      files.map(async (file) => {
        // Проверка формата на клиенте — чтобы не гонять на сервер заведомо неподходящие файлы.
        const dotIndex = file.name.lastIndexOf('.');
        const extension = dotIndex === -1 ? '' : file.name.slice(dotIndex).toLowerCase();
        if (!ALLOWED_UPLOAD_EXTENSIONS.includes(extension)) {
          return {
            name: file.name,
            status: 'rejected',
            message: 'Формат не поддерживается. Допустимы: PDF, DOCX, JPEG, PNG.',
          };
        }

        try {
          const taskId = await uploadFile(file);
          // Копию держим только для тех форматов, которые можно показать
          // в браузере (pdf и изображения) — критерий «оригинал внутри приложения».
          if (taskId && VIEWABLE_EXTENSIONS.includes(extension)) {
            const url = URL.createObjectURL(file);
            // Двойной ключ: по id задачи и по имени — на случай, если
            // контракт ответа изменится и id не придёт.
            originalsRef.current.set(`api-${taskId}`, { url, name: file.name });
            originalsRef.current.set(file.name, { url, name: file.name });
          }
          return { name: file.name, status: 'sent', message: '' };
        } catch (error) {
          // Сообщение приходит с бэкенда (неподдерживаемый формат, пустой файл и т.п.)
          // или означает, что сервер недоступен.
          return { name: file.name, status: 'failed', message: error.message };
        }
      })
    );

    setUploadQueue(results);

    const sentCount = results.filter((item) => item.status === 'sent').length;
    const failedCount = results.length - sentCount;

    if (sentCount > 0) {
      setUploadMessage(
        files.length === 1
          ? `Файл «${results.find((item) => item.status === 'sent').name}» отправлен на обработку.`
          : `Отправлено на обработку: ${sentCount} из ${results.length} файлов.`
      );
    }
    if (failedCount > 0) {
      setUploadError(
        `Не отправлено файлов: ${failedCount}. Причина — у соответствующего файла в списке ниже.`
      );
    }
  };

  // Удаление выбранного документа (BUG-03 из отчёта о тестировании:
  // DELETE /api/tasks/{id} на бэкенде работает, но кнопка в UI отсутствовала).
  // После успеха убираем документ из списка и его связи, чтобы граф
  // обновился сразу, не дожидаясь следующего опроса.
  const handleDelete = async () => {
    const doc = documents.find((item) => item.id === selectedId);
    if (!doc) return;

    const confirmed = window.confirm(
      `Удалить документ «${doc.label}» и все его связи из графа?`
    );
    if (!confirmed) return;

    setDeleteMessage('');
    setDeleteError('');

    try {
      await deleteTask(doc.taskId);
      // Локальная копия оригинала (object URL) больше не нужна.
      originalsRef.current.delete(doc.id);
      originalsRef.current.delete(doc.label);
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setLinks((prev) => prev.filter(
        (link) => link.source !== doc.id && link.target !== doc.id
      ));
      setSelectedId(null);
      setDeleteMessage(`Документ «${doc.label}» удалён.`);
    } catch (error) {
      setDeleteError(error.message);
    }
  };

  const selectedDocument = documents.find((doc) => doc.id === selectedId);
  const processingCount = documents.filter(
    (doc) => ['queued', 'processing'].includes(doc.status)
  ).length;
  const availableTypes = [...new Set(documents.map((doc) => doc.type))];
  const availableDates = [...new Set(documents.map((doc) => doc.date))];

  const filteredDocuments = documents.filter((doc) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      doc.label.toLowerCase().includes(query) ||
      doc.description.toLowerCase().includes(query) ||
      // Поиск по типу тоже работает: «договор» находит все договоры.
      doc.type.toLowerCase().includes(query);

    const matchesType = selectedType === 'all' || doc.type === selectedType;
    const matchesStatus = selectedStatus === 'all' || doc.status === selectedStatus;
    const matchesDate = selectedDate === 'all' || doc.date === selectedDate;

    return matchesSearch && matchesType && matchesStatus && matchesDate;
  });

  // Оригинал документа: файл, загруженный в этой сессии. Бэкенд-макет
  // не хранит файлы, поэтому у документов «старых» оригинала нет —
  // карточка показывает честную заглушку.
  const originalFile = selectedDocument
    ? originalsRef.current.get(selectedDocument.id) ??
      originalsRef.current.get(selectedDocument.label) ??
      null
    : null;

  // Соседи выбранного документа по связям из API.
  const relatedDocuments = selectedDocument
    ? Array.from(
        links
          .filter((link) => link.source === selectedDocument.id || link.target === selectedDocument.id)
          .map((link) => ({
            docId: link.source === selectedDocument.id ? link.target : link.source,
            kind: link.label,
          }))
          .reduce((map, item) => {
            // Связь может храниться в обе стороны — оставляем одну запись на документ.
            if (!map.has(item.docId)) map.set(item.docId, item);
            return map;
          }, new Map())
          .values()
      )
        .map(({ docId, kind }) => ({ doc: documents.find((doc) => doc.id === docId), kind }))
        .filter((item) => item.doc)
    : [];

  const layoutPositions = computeLayout(documents, links);

  const nodes = filteredDocuments.map((doc) => {
    const position = layoutPositions[doc.id] ?? { x: 0, y: 0 };

    return {
      id: doc.id,
      type: 'document',
      position,
      selected: doc.id === selectedId,
      data: {
        label: doc.label,
        type: doc.type,
        date: doc.date,
        status: doc.status,
        color: typeColors[doc.type] || '#94a3b8',
      },
    };
  });

  const visibleNodeIds = new Set(filteredDocuments.map((doc) => doc.id));
  // Связь может храниться в обе стороны (A→B и B→A) — рисуем одно ребро.
  const seenPairs = new Set();
  const visibleEdges = links
    .filter((link) => visibleNodeIds.has(link.source) && visibleNodeIds.has(link.target))
    .filter((link) => {
      const pair = link.source < link.target
        ? `${link.source}|${link.target}`
        : `${link.target}|${link.source}`;
      if (seenPairs.has(pair)) return false;
      seenPairs.add(pair);
      return true;
    })
    .map((link) => ({
      id: link.id,
      source: link.source,
      target: link.target,
      type: 'smoothstep',
      label: link.label,
      style: { stroke: '#94a3b8', strokeWidth: 1.5 },
      labelStyle: { fill: '#475569', fontSize: 11 },
    }));

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Архив документов</h1>
          <p>Граф взаимосвязей и обработка документов</p>
        </div>
        <span>В обработке: {processingCount}</span>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <h2>Граф документов</h2>

          <div className="upload-section">
            <input
              ref={fileInputRef}
              type="file"
              hidden
              multiple
              accept={ACCEPTED_UPLOAD_TYPES}
              onChange={handleUpload}
            />
            <button
              type="button"
              className="upload-button"
              onClick={() => fileInputRef.current?.click()}
            >
              Загрузить документы
            </button>
            {uploadMessage && (
              <div className="notice notice-success">{uploadMessage}</div>
            )}
            {uploadError && (
              <div className="notice notice-error">{uploadError}</div>
            )}

            {uploadQueue.length > 0 && (
              <div className="upload-queue">
                <span className="upload-queue-caption">Загруженные файлы</span>
                {uploadQueue.map((item, index) => (
                  <div
                    className={`upload-queue-item upload-queue-item-${item.status}`}
                    key={`${index}-${item.name}`}
                  >
                    <span className="upload-queue-name">{item.name}</span>
                    <span className="upload-queue-status">
                      {item.status === 'uploading' && 'Отправка…'}
                      {item.status === 'sent' && 'Отправлен'}
                      {item.status === 'rejected' && 'Формат не подходит'}
                      {item.status === 'failed' && 'Ошибка'}
                    </span>
                    {item.message && (
                      <span className="upload-queue-message">{item.message}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <input
            type="search"
            className="search-input"
            placeholder="Найти документ в графе"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <div className="filters-section">
            <label className="filter-field">
              <span>Тип документа</span>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
              >
                <option value="all">Все типы</option>
                {availableTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>

            <label className="filter-field">
              <span>Статус обработки</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
              >
                <option value="all">Все статусы</option>
                {Object.entries(stages).map(([key, stage]) => (
                  <option key={key} value={key}>
                    {stage.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="filter-field">
              <span>Дата загрузки</span>
              <select
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              >
                <option value="all">Все даты</option>
                {availableDates.map((date) => (
                  <option key={date} value={date}>
                    {date}
                  </option>
                ))}
              </select>
            </label>

            {(searchQuery || selectedType !== 'all' || selectedStatus !== 'all' || selectedDate !== 'all') && (
              <button
                type="button"
                className="reset-filters-button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedType('all');
                  setSelectedStatus('all');
                  setSelectedDate('all');
                }}
              >
                Сбросить фильтры
              </button>
            )}
          </div>

          {apiError && (
            <div className="api-warning">{apiError}</div>
          )}

          <div className="document-list-section">
            <span className="section-caption">
              Список документов ({filteredDocuments.length})
            </span>

            {filteredDocuments.length > 0 ? (
              <div className="document-list">
                {filteredDocuments.map((doc) => {
                  const stage = stages[doc.status] || stages.queued;
                  const isActive = doc.status === 'processing';

                  return (
                    <button
                      key={doc.id}
                      type="button"
                      className={`document-list-item ${selectedId === doc.id ? 'document-list-item-selected' : ''}`}
                      onClick={() => setSelectedId(doc.id)}
                    >
                      <div className="document-list-top">
                        <span
                          className="document-node-dot"
                          style={{ background: typeColors[doc.type] || '#94a3b8' }}
                        />
                        <span className="document-list-type">{doc.type}</span>
                        <span className="document-list-date">{doc.date}</span>
                      </div>
                      <div className="document-list-title">{doc.label}</div>
                      <div className="document-list-status" style={{ color: stage.color }}>
                        <span className={`status-dot ${isActive ? 'status-dot-active' : ''}`} />
                        {stage.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
            <div className="empty-state">
              <p>Документов пока нет. Загрузите файл кнопкой выше — он появится в списке и на графе.</p>
            </div>
            )}
          </div>

          {documents.length > 0 && visibleEdges.length === 0 && (
            <div className="notice notice-neutral">
              Связи между документами пока не найдены.
            </div>
          )}

          <div className="graph-summary">
            <span className="graph-summary-title">В текущем графе</span>
            <div className="graph-summary-stats">
              <div>
                <strong>{filteredDocuments.length}</strong>
                <span>документов</span>
              </div>
              <div>
                <strong>{visibleEdges.length}</strong>
                <span>связей</span>
              </div>
            </div>
          </div>
        </aside>
        <div className="graph">
          <ReactFlow
            nodes={nodes}
            edges={visibleEdges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            maxZoom={2}
            onNodeClick={(_, node) => setSelectedId(node.id)}
          >
            <Background color="#d8dbe0" gap={24} />
            <Controls />
            <MiniMap />
          </ReactFlow>
          {documents.length === 0 && (
            <div className="graph-empty-overlay">
              <p>Документов пока нет.</p>
              <p>Загрузите документ в левой панели — он появится здесь после обработки.</p>
            </div>
          )}
        </div>

        <aside className="details">
          <h2>Обработка документа</h2>

          {selectedDocument ? (
            <div className="document-card">
              <span className="document-badge">{selectedDocument.type}</span>
              <h3>{selectedDocument.label}</h3>

              <div className="document-field">
                <span>ID документа</span>
                <strong>{selectedDocument.id}</strong>
              </div>

              <div className="document-field">
                <span>Загружен</span>
                <strong>{selectedDocument.createdAt}</strong>
              </div>

              <div className="document-field">
                <span>Обработка завершена</span>
                <strong>
                  {selectedDocument.finishedAt ??
                    // Задача ещё в очереди или в работе — времени завершения нет.
                    '— (не завершена)'}
                </strong>
              </div>

              <div className="document-field">
                <span>Статус</span>
                <strong
                  className="status-label"
                  style={{ color: stages[selectedDocument.status].color }}
                >
                  {stages[selectedDocument.status].label}
                </strong>
              </div>

              {selectedDocument.status === 'processing' && (
                <div className="progress-section">
                  <div className="progress-heading">
                    <span>Ход обработки</span>
                    <strong>{getProgress(selectedDocument.status)}%</strong>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-valuenow={getProgress(selectedDocument.status)}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-label="Прогресс обработки"
                  >
                    <div
                      className="progress-fill"
                      style={{ width: `${getProgress(selectedDocument.status)}%` }}
                    />
                  </div>
                  <p className="helper-text">
                    Не закрывайте приложение. Обработка может занять некоторое время.
                  </p>
                </div>
              )}

              {selectedDocument.status === 'queued' && (
                <div className="notice notice-neutral">
                  Документ ожидает освобождения ресурсов для начала обработки.
                </div>
              )}

              {selectedDocument.status === 'error' && (
                <div className="notice notice-error">
                  Не удалось обработать документ.{' '}
                  {selectedDocument.errorMessage
                    ? selectedDocument.errorMessage
                    : 'Причина не указана — проверьте файл и попробуйте ещё раз.'}
                </div>
              )}

              {selectedDocument.status === 'completed' && (
                <div className="notice notice-success">
                  Документ обработан. Результаты доступны для просмотра.
                </div>
              )}

              <div className="document-description">
                <span>Описание</span>
                <p>{selectedDocument.description}</p>
              </div>

              {/* Атрибуты: бэкенд пока не отдаёт своих — показываем те,
                  что есть из данных задачи. */}
              <div className="document-attributes">
                <span>Атрибуты</span>
                {selectedDocument.attributes ? (
                  <dl className="attributes-list">
                    {Object.entries(selectedDocument.attributes).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <dl className="attributes-list">
                    <div>
                      <dt>Тип документа</dt>
                      <dd>{selectedDocument.type}</dd>
                    </div>
                    <div>
                      <dt>Файл</dt>
                      <dd>{selectedDocument.label}</dd>
                    </div>
                    <div>
                      <dt>ID задачи</dt>
                      <dd className="attributes-id">{selectedDocument.id}</dd>
                    </div>
                  </dl>
                )}
              </div>

              {/* Извлечённый текст: эндпоинта на бэкенде нет — блок появится
                  сам, как только задача начнёт возвращать extractedText. */}
              <div className="document-extracted-text">
                <span>Извлечённый текст</span>
                {selectedDocument.text ? (
                  <pre className="extracted-text-body">{selectedDocument.text}</pre>
                ) : (
                  <p className="helper-text">
                    Текст документа ещё не извлечён или не передаётся сервером.
                  </p>
                )}
              </div>

              {/* Оригинальный файл: бэкенд его не хранит, поэтому показываем
                  копию, загруженную в этой сессии. */}
              <div className="document-original">
                <span>Оригинал файла</span>
                {originalFile ? (
                  extensionOf(originalFile.name) === '.pdf' ? (
                    <iframe
                      className="original-viewer"
                      src={originalFile.url}
                      title={`Просмотр: ${originalFile.name}`}
                    />
                  ) : (
                    <img
                      className="original-viewer original-image"
                      src={originalFile.url}
                      alt={`Оригинал: ${originalFile.name}`}
                    />
                  )
                ) : (
                  <p className="helper-text">
                    {extensionOf(selectedDocument.label) === '.docx'
                      ? 'DOCX не просматривается в браузере — покажем после добавления серверного просмотрщика.'
                      : 'Оригинал недоступен: сервер не хранит файлы. Загрузите документ в этой сессии, чтобы увидеть его здесь.'}
                  </p>
                )}
              </div>

              {/* Кнопки «Начать/Повторить обработку» и «Имитировать ошибку»
                  удалены: статусы теперь приходят только с бэкенда. */}

              <div className="related-documents">
                <span>Связанные документы</span>
                {relatedDocuments.length > 0 ? (
                  relatedDocuments.map(({ doc, kind }) => (
                    <button
                      key={doc.id}
                      type="button"
                      className="related-document-button"
                      onClick={() => setSelectedId(doc.id)}
                    >
                      <span className="document-list-type">{doc.type}</span>
                      <span>{doc.label}</span>
                      <span className="related-kind">{kind}</span>
                    </button>
                  ))
                ) : (
                  <p className="helper-text">
                    Связи с другими документами пока не найдены.
                  </p>
                )}
              </div>

              {deleteMessage && (
                <div className="notice notice-success">{deleteMessage}</div>
              )}
              {deleteError && (
                <div className="notice notice-error">{deleteError}</div>
              )}

              <div className="card-actions">
                <button className="secondary-button" onClick={() => setSelectedId(null)}>
                  Сбросить выбор
                </button>
                <button
                  className="delete-button"
                  type="button"
                  onClick={handleDelete}
                >
                  Удалить документ
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <p>Выбери документ на графе, чтобы посмотреть статус обработки.</p>
              <p>Цветная метка у каждого документа показывает его текущее состояние.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
