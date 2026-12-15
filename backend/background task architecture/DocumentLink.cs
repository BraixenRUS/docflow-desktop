namespace DocFlow.Api.Models;

/// <summary>
/// Связь между двумя документами (задачами).
///
/// ВНИМАНИЕ: сейчас связи создаёт Worker по простой эвристике —
/// совпадению числовых фрагментов в именах файлов (см. Worker.cs).
/// Это ИМИТАЦИЯ "автоматически определённых связей":
/// реального анализа содержимого документов пока нет.
/// </summary>
public class DocumentLink
{
    public Guid Id { get; set; }
    public Guid SourceTaskId { get; set; }
    public Guid TargetTaskId { get; set; }

    // Тип связи (подпись на ребре графа). Сейчас один вид — "Совпадение номера".
    public string Kind { get; set; } = "Совпадение номера";

    public DateTime CreatedAt { get; set; }
}