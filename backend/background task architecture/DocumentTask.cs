namespace DocFlow.Api.Models;

public class DocumentTask
{
    public Guid Id { get; set; }
    public string FileName { get; set; } = default!;
    public string Status { get; set; } = "Queued";   // Queued | Running | Done | Error

    // ВНИМАНИЕ: тип определяется эвристикой по имени файла (см. TaskQueue.InferType).
    // Это имитация классификации, реального анализа содержимого документа пока нет.
    public string DocumentType { get; set; } = "Прочее";

    public string? ErrorMessage { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? FinishedAt { get; set; }
}