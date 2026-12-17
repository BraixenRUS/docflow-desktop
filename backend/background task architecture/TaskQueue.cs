using System.Collections.Concurrent;
using System.Threading.Channels;
using DocFlow.Api.Models;

namespace DocFlow.Api.Services;

public class TaskQueue
{
    private readonly ConcurrentDictionary<Guid, DocumentTask> _tasks = new();
    private readonly ConcurrentDictionary<Guid, DocumentLink> _links = new();
    private readonly Channel<Guid> _channel = Channel.CreateUnbounded<Guid>();

    public DocumentTask Create(string fileName)
    {
        var task = new DocumentTask
        {
            Id = Guid.NewGuid(),
            FileName = fileName,
            DocumentType = DocumentAnalyzer.DetermineType(fileName, string.Empty),
            Status = "Queued",
            CreatedAt = DateTime.UtcNow
        };
        _tasks[task.Id] = task;
        return task;
    }

    public void SetFilePath(Guid id, string filePath)
    {
        if (_tasks.TryGetValue(id, out var t))
            t.FilePath = filePath;
    }

    public void Enqueue(Guid id) => _channel.Writer.TryWrite(id);

    public DocumentTask? Get(Guid id) =>
        _tasks.TryGetValue(id, out var t) ? t : null;

    public IReadOnlyCollection<DocumentTask> All() =>
        _tasks.Values.OrderByDescending(t => t.CreatedAt).ToList();

    public IAsyncEnumerable<Guid> ReadAllAsync(CancellationToken ct) =>
        _channel.Reader.ReadAllAsync(ct);

    /// <summary>
    /// Добавляет связь, если такой пары (в любую сторону) ещё нет.
    /// Возвращает созданную связь или null, если связь уже была.
    /// </summary>
    public DocumentLink? AddLink(Guid sourceId, Guid targetId, string kind)
    {
        if (sourceId == targetId) return null;

        var exists = _links.Values.Any(l =>
            ((l.SourceTaskId == sourceId && l.TargetTaskId == targetId) ||
             (l.SourceTaskId == targetId && l.TargetTaskId == sourceId)) &&
            string.Equals(l.Kind, kind, StringComparison.OrdinalIgnoreCase));

        // Для графа достаточно одного ребра между парой документов — если уже есть любая связь, не дублируем
        var pairExists = _links.Values.Any(l =>
            (l.SourceTaskId == sourceId && l.TargetTaskId == targetId) ||
            (l.SourceTaskId == targetId && l.TargetTaskId == sourceId));

        if (exists || pairExists) return null;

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

    public void Update(Guid id, Action<DocumentTask> mutate)
    {
        if (_tasks.TryGetValue(id, out var t))
            mutate(t);
    }

    public bool Delete(Guid id)
    {
        if (!_tasks.TryRemove(id, out var task))
            return false;

        foreach (var link in _links.Values
                     .Where(l => l.SourceTaskId == id || l.TargetTaskId == id)
                     .ToList())
        {
            _links.TryRemove(link.Id, out _);
        }

        if (!string.IsNullOrEmpty(task.FilePath) && System.IO.File.Exists(task.FilePath))
        {
            try { System.IO.File.Delete(task.FilePath); } catch { /* ignore */ }
        }

        return true;
    }
}
