using System.Text.RegularExpressions;
using DocFlow.Api.Services;

namespace DocFlow.Api.Workers;

/// <summary>
/// Фоновый воркер: по одному читает id из очереди и "обрабатывает" документ.
/// </summary>
public class Worker : BackgroundService
{
    private readonly TaskQueue _queue;
    private readonly ILogger<Worker> _logger;

    public Worker(TaskQueue queue, ILogger<Worker> logger)
    {
        _queue = queue;
        _logger = logger;
    }

    /// <summary>
    /// Извлекает из имени файла числовые фрагменты длиной от 2 символов:
    /// "Договор № 123.pdf" -> ["123"].
    /// </summary>
    private static IReadOnlySet<string> NumberTokens(string fileName)
    {
        var name = System.IO.Path.GetFileNameWithoutExtension(fileName);
        var matches = Regex.Matches(name, @"\d{2,}");
        return matches.Select(m => m.Value).ToHashSet();
    }

    /// <summary>
    /// Создаёт связи "новый документ -> все уже знакомые документы",
    /// у которых есть общий числовой фрагмент в имени.
    /// ИМИТАЦИЯ: основана на именах файлов, а не на содержимом.
    /// </summary>
    private void FindLinks(Guid finishedId)
    {
        var finished = _queue.Get(finishedId);
        if (finished is null) return;

        var tokens = NumberTokens(finished.FileName);
        if (tokens.Count == 0) return;

        foreach (var other in _queue.All())
        {
            if (other.Id == finishedId) continue;

            var shared = tokens.Intersect(NumberTokens(other.FileName)).ToList();
            if (shared.Count > 0)
            {
                _queue.AddLink(finishedId, other.Id, "Совпадение номера");
                _logger.LogInformation("Link {Source} -> {Target} ({Kind})", finishedId, other.Id, "Совпадение номера");
            }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await foreach (var id in _queue.ReadAllAsync(ct))
        {
            _queue.Update(id, t => t.Status = "Running");
            _logger.LogInformation("Task {Id} started", id);

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(10), ct);   // mock-обработка

                _queue.Update(id, t =>
                {
                    t.Status = "Done";
                    t.FinishedAt = DateTime.UtcNow;
                });
                _logger.LogInformation("Task {Id} done", id);

                // ИМИТАЦИЯ автоматического определения связей:
                // ищем среди других документов совпадение числовых фрагментов
                // в именах (например, "договор 123" и "счёт 123").
                // Это НЕ реальный анализ содержимого — при появлении настоящего
                // этапа анализа замените этот блок.
                FindLinks(id);
            }
            catch (OperationCanceledException)
            {
                _queue.Update(id, t =>
                {
                    t.Status = "Error";
                    t.ErrorMessage = "Отменено";
                    t.FinishedAt = DateTime.UtcNow;
                });
                throw;
            }
            catch (Exception ex)
            {
                _queue.Update(id, t =>
                {
                    t.Status = "Error";
                    t.ErrorMessage = ex.Message;
                    t.FinishedAt = DateTime.UtcNow;
                });
                _logger.LogError(ex, "Task {Id} failed", id);
            }
        }
    }
}