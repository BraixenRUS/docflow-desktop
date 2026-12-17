using DocFlow.Api.Services;
using DocumentPipeline.Pipeline;

namespace DocFlow.Api.Workers;

public class Worker : BackgroundService
{
    private readonly TaskQueue _queue;
    private readonly DocumentExtractionPipeline _pipeline;
    private readonly ILogger<Worker> _logger;

    public Worker(
        TaskQueue queue,
        DocumentExtractionPipeline pipeline,
        ILogger<Worker> logger)
    {
        _queue = queue;
        _pipeline = pipeline;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await foreach (var id in _queue.ReadAllAsync(ct))
        {
            var task = _queue.Get(id);
            if (task is null) continue;

            _queue.Update(id, t => t.Status = "Running");
            _logger.LogInformation("Task {Id} started", id);

            try
            {
                if (string.IsNullOrEmpty(task.FilePath) || !System.IO.File.Exists(task.FilePath))
                    throw new FileNotFoundException($"Файл задачи не найден: {task.FilePath}");

                var text = await Task.Run(() => _pipeline.Process(task.FilePath), ct);
                var analysis = DocumentAnalyzer.Analyze(task.FileName, text);

                _queue.Update(id, t =>
                {
                    t.ExtractedText = text;
                    t.DocumentType = analysis.DocumentType;
                    t.Attributes = analysis.Attributes;
                    t.References = analysis.References;
                    t.Status = "Done";
                    t.FinishedAt = DateTime.UtcNow;
                });

                _logger.LogInformation(
                    "Task {Id} done: type={Type}, attrs=[{Attrs}], refs={RefCount}",
                    id,
                    analysis.DocumentType,
                    string.Join(", ", analysis.Attributes.Select(kv => $"{kv.Key}={kv.Value}")),
                    analysis.References.Count);

                LinkFinder.CreateLinks(id, _queue, _logger);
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