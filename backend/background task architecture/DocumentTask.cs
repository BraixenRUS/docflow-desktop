using System.Text.Json.Serialization;

namespace DocFlow.Api.Models;

public class DocumentReference
{
    public string? Type { get; set; }
    public string Number { get; set; } = default!;
    public string? Date { get; set; }
}

public class DocumentTask
{
    public Guid Id { get; set; }
    public string FileName { get; set; } = default!;
    public string Status { get; set; } = "Queued";   // Queued | Running | Done | Error

    // Тип определяется по тексту документа (DocumentAnalyzer), имя файла — только fallback
    public string DocumentType { get; set; } = "Прочее";

    public string? ErrorMessage { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? FinishedAt { get; set; }

    // Извлечённый текст (фронт читает как extractedText)
    public string? ExtractedText { get; set; }

    // Атрибуты: "Тип документа", "Номер", "Дата", "ИНН", "Сумма" и т.д.
    public Dictionary<string, string>? Attributes { get; set; }

    // Явные упоминания других документов в тексте (для связывания независимо от порядка)
    [JsonIgnore]
    public List<DocumentReference> References { get; set; } = new();

    // Путь к файлу на диске (не отдаём в JSON)
    [JsonIgnore]
    public string? FilePath { get; set; }
}