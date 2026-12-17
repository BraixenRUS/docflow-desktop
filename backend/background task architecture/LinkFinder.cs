using DocFlow.Api.Models;

namespace DocFlow.Api.Services;

/// <summary>
/// Сопоставление документов по номеру и дате (свои атрибуты и явные ссылки).
/// Работает независимо от порядка загрузки и не создаёт дубли связей.
/// </summary>
public static class LinkFinder
{
    public static void CreateLinks(Guid newTaskId, TaskQueue queue, ILogger logger)
    {
        var newTask = queue.Get(newTaskId);
        if (newTask is null || newTask.Status != "Done") return;

        foreach (var other in queue.All())
        {
            if (other.Id == newTaskId) continue;
            if (other.Status != "Done") continue;

            var kind = DetermineLinkKind(newTask, other);
            if (kind is not null)
            {
                var added = queue.AddLink(newTask.Id, other.Id, kind);
                if (added is not null)
                {
                    logger.LogInformation(
                        "Link created: {Source} -> {Target} ({Kind})",
                        newTask.Id, other.Id, kind);
                }
            }
        }
    }

    private static string? DetermineLinkKind(DocumentTask a, DocumentTask b)
    {
        var aNum = GetAttr(a, "Номер");
        var aDate = GetAttr(a, "Дата");
        var bNum = GetAttr(b, "Номер");
        var bDate = GetAttr(b, "Дата");

        // 1. Совпадение собственных номера и даты двух документов
        // (например, Договор № 15 и Спецификация № 15 от той же даты)
        if (!string.IsNullOrEmpty(aNum) && !string.IsNullOrEmpty(bNum) &&
            string.Equals(aNum, bNum, StringComparison.OrdinalIgnoreCase))
        {
            if (!string.IsNullOrEmpty(aDate) && !string.IsNullOrEmpty(bDate))
            {
                if (string.Equals(aDate, bDate, StringComparison.OrdinalIgnoreCase))
                    return "Совпадение номера и даты";
            }
            else
            {
                return "Совпадение номера";
            }
        }

        // 2. Явная ссылка в тексте A на документ B
        var refAB = MatchReference(a.References, b);
        if (refAB is not null)
            return refAB;

        // 3. Явная ссылка в тексте B на документ A (независимость от порядка загрузки)
        var refBA = MatchReference(b.References, a);
        if (refBA is not null)
            return refBA;

        return null;
    }

    private static string? MatchReference(List<DocumentReference> references, DocumentTask target)
    {
        var targetNum = GetAttr(target, "Номер");
        var targetDate = GetAttr(target, "Дата");
        if (string.IsNullOrEmpty(targetNum)) return null;

        foreach (var r in references)
        {
            if (string.IsNullOrEmpty(r.Number)) continue;
            if (!string.Equals(r.Number, targetNum, StringComparison.OrdinalIgnoreCase))
                continue;

            // Если у ссылки указан тип и у целевого документа тип известен — они должны быть совместимы
            if (!string.IsNullOrEmpty(r.Type) &&
                !string.IsNullOrEmpty(target.DocumentType) &&
                target.DocumentType != "Прочее" &&
                !TypesCompatible(r.Type, target.DocumentType))
            {
                continue;
            }

            // Если указаны обе даты — они должны совпадать
            if (!string.IsNullOrEmpty(r.Date) && !string.IsNullOrEmpty(targetDate) &&
                !string.Equals(r.Date, targetDate, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (!string.IsNullOrEmpty(r.Date) && !string.IsNullOrEmpty(targetDate))
                return "Явная ссылка (номер и дата)";

            return "Явная ссылка (номер)";
        }

        return null;
    }

    private static bool TypesCompatible(string refType, string docType)
    {
        if (string.Equals(refType, docType, StringComparison.OrdinalIgnoreCase))
            return true;

        // "Счет" / "Счёт" и прочие вариации
        static string Canon(string s) => s.ToLowerInvariant().Replace('ё', 'е');
        return Canon(refType) == Canon(docType);
    }

    private static string? GetAttr(DocumentTask task, string key)
    {
        if (task.Attributes is not null &&
            task.Attributes.TryGetValue(key, out var value) &&
            !string.IsNullOrWhiteSpace(value))
        {
            return value;
        }
        return null;
    }
}