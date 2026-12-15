using System.Collections.Concurrent;
using System.Threading.Channels;
using DocFlow.Api.Models;

namespace DocFlow.Api.Services;

/// <summary>
/// In-memory очередь + хранилище статусов.
/// Регистрируется синглтоном — живёт всё время работы приложения.
/// </summary>
public class TaskQueue
{
    private readonly ConcurrentDictionary<Guid, DocumentTask> _tasks = new();
    private readonly ConcurrentDictionary<Guid, DocumentLink> _links = new();
    private readonly Channel<Guid> _channel = Channel.CreateUnbounded<Guid>();

    /// <summary>
    /// Эвристика определения типа по имени файла — ИМИТАЦИЯ классификации.
    /// Замените на реальный анализ при появлении соответствующего этапа обработки.
    /// </summary>
    private static string InferType(string fileName)
    {
        string lower = fileName.ToLowerInvariant();
        if (lower.Contains("договор")) return "Договор";
        if (lower.Contains("акт")) return "Акт";
        if (lower.Contains("счёт") || lower.Contains("счет")) return "Счёт";
        if (lower.Contains("спецификац")) return "Спецификация";
        if (lower.Contains("платеж") || lower.Contains("платёж")) return "Платёжное поручение";
        if (lower.Contains("накладн")) return "Накладная";
        return "Прочее";
    }

    public DocumentTask Create(string fileName)
    {
        var task = new DocumentTask
        {
            Id = Guid.NewGuid(),
            FileName = fileName,
            DocumentType = InferType(fileName),
            Status = "Queued",
            CreatedAt = DateTime.UtcNow
        };
        _tasks[task.Id] = task;
        _channel.Writer.TryWrite(task.Id);   // ставим в очередь
        return task;
    }

    public DocumentTask? Get(Guid id) =>
        _tasks.TryGetValue(id, out var t) ? t : null;

    public IReadOnlyCollection<DocumentTask> All() =>
        _tasks.Values.OrderByDescending(t => t.CreatedAt).ToList();

    // Чтение из канала — используется воркером
    public IAsyncEnumerable<Guid> ReadAllAsync(CancellationToken ct) =>
        _channel.Reader.ReadAllAsync(ct);

    // --- Связи между документами (создаёт Worker, отдаёт GraphController) ---

    public DocumentLink AddLink(Guid sourceId, Guid targetId, string kind)
    {
        var link = new DocumentLink
        {
            Id = Guid.NewGuid(),
            SourceTaskId = sourceId,
            TargetTaskId = targetId,
            Kind = kind,
            CreatedAt = DateTime.UtcNow
        };
        _links[link.Id] = link;
        return link;
    }

    public IReadOnlyCollection<DocumentLink> Links() =>
        _links.Values.ToList();

    // Метод обновления статуса — вызывается воркером
    public void Update(Guid id, Action<DocumentTask> mutate)
    {
        if (_tasks.TryGetValue(id, out var t))
        {
            mutate(t);
        }
    }
}