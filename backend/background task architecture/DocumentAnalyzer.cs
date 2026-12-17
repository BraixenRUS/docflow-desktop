using System.Globalization;
using System.Text.RegularExpressions;
using DocFlow.Api.Models;

namespace DocFlow.Api.Services;

public class DocumentAnalysisResult
{
    public string DocumentType { get; set; } = "Прочее";
    public Dictionary<string, string> Attributes { get; set; } = new();
    public List<DocumentReference> References { get; set; } = new();
}

/// <summary>
/// Правила извлечения атрибутов, определения типа и поиска явных ссылок
/// по распознанному тексту документа (Задача 2).
/// </summary>
public static class DocumentAnalyzer
{
    private static readonly Regex HeaderNumberRegex = new(
        @"(?:№|N|Номер\s*(?:документа)?)\s*[:№]?\s*([А-Яа-яA-Za-z0-9][А-Яа-яA-Za-z0-9\-\/]{0,31})",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex DateRegex = new(
        @"\b(\d{1,2})[./](\d{1,2})[./](\d{2,4})\b",
        RegexOptions.Compiled);

    private static readonly Regex RussianDateRegex = new(
        @"\b(\d{1,2})\s+(январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])\s+(\d{4})\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex InnRegex = new(
        @"\bИНН\s*[:№]?\s*(\d{10,12})\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex AmountRegex = new(
        @"(\d[\d\s]{2,}(?:[.,]\d{1,2})?)\s*(?:руб\.?|рублей|₽)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // Явная ссылка: "Договор № 123 от 01.02.2024" или "Договор от 01.02.2024 № 123"
    private static readonly Regex ExplicitRefRegex = new(
        @"(?<type>Федеральный\s+конституционный\s+закон|Федеральный\s+закон|Указ|Постановление(?:\s+Правительства\s+РФ)?|Приказ|Распоряжение|Договор|Спецификация|Счёт-фактура|Счет-фактура|Счёт|Счет|Акт\s+сверки|Акт|Накладная|Платёжное\s+поручение|Платежное\s+поручение|Доп\.?\s*соглашение|Дополнительное\s+соглашение|Письмо|Кодекс)" +
        @"(?:\s+РФ|\s+Российской\s+Федерации)?" +
        @"(?:\s+от\s+(?<date1>\d{1,2}[./]\d{1,2}[./]\d{2,4}))?" +
        @"\s*(?:№|N)\s*(?<num>[А-Яа-яA-Za-z0-9\-\/]+)" +
        @"(?:\s+от\s+(?<date2>\d{1,2}[./]\d{1,2}[./]\d{2,4}))?",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // Общая ссылка без типа: "№ 123 от 01.02.2024"
    private static readonly Regex GenericNumberDateRefRegex = new(
        @"(?:№|N)\s*(?<num>[А-Яа-яA-Za-z0-9\-\/]+)\s+от\s+(?<date>\d{1,2}[./]\d{1,2}[./]\d{2,4})",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static DocumentAnalysisResult Analyze(string fileName, string text)
    {
        var result = new DocumentAnalysisResult();
        var safeText = text ?? string.Empty;
        var header = safeText.Length > 1500 ? safeText[..1500] : safeText;

        result.DocumentType = DetermineType(fileName, safeText);

        // 1. Номер и дата собственного документа — берём из шапки (первые 1500 символов),
        // чтобы случайно не схватить дату/номер из ссылки в середине текста.
        var ownNumber = ExtractOwnNumber(header, safeText);
        var ownDate = ExtractOwnDate(header, safeText);

        if (!string.IsNullOrWhiteSpace(ownNumber))
            result.Attributes["Номер"] = ownNumber!;

        if (!string.IsNullOrWhiteSpace(ownDate))
            result.Attributes["Дата"] = ownDate!;

        result.Attributes["Тип документа"] = result.DocumentType;

        var inn = InnRegex.Match(safeText);
        if (inn.Success)
            result.Attributes["ИНН"] = inn.Groups[1].Value;

        var amount = AmountRegex.Match(safeText);
        if (amount.Success)
            result.Attributes["Сумма"] = amount.Groups[1].Value.Trim();

        // 2. Явные ссылки на другие документы по всему тексту
        result.References = ExtractReferences(safeText, result.DocumentType, ownNumber, ownDate);

        return result;
    }

    public static string DetermineType(string fileName, string text)
    {
        // Сначала анализируем текст (шапку), потом имя файла как fallback
        var source = (text ?? string.Empty).Length > 1500
            ? text[..1500]
            : (text ?? string.Empty);

        var byText = Classify(source, preferSpecific: true);
        if (byText != "Прочее")
            return byText;

        var byFileName = Classify(Path.GetFileNameWithoutExtension(fileName), preferSpecific: true);
        return byFileName;
    }

    private static string Classify(string input, bool preferSpecific)
    {
        if (string.IsNullOrWhiteSpace(input)) return "Прочее";
        var lower = input.ToLowerInvariant();

        // Составные типы проверяем раньше общих
        if (lower.Contains("акт сверки")) return "Акт сверки";
        if (lower.Contains("счет-фактура") || lower.Contains("счёт-фактура")) return "Счёт-фактура";
        if (lower.Contains("дополнительное соглашение") || lower.Contains("доп. соглашение") || lower.Contains("доп соглашение"))
            return "Доп. соглашение";
        if (lower.Contains("платежное поручение") || lower.Contains("платёжное поручение"))
            return "Платёжное поручение";

        // Нормативные акты РФ (для датасета)
        if (lower.Contains("федеральный закон") || lower.Contains("федерального закона"))
            return "Федеральный закон";
        if (lower.Contains("постановление"))
            return "Постановление";
        if (lower.Contains("распоряжение"))
            return "Распоряжение";
        if (lower.Contains("приказ"))
            return "Приказ";
        if (lower.Contains("указ"))
            return "Указ";

        // Деловые документы
        if (lower.Contains("спецификац")) return "Спецификация";
        if (lower.Contains("накладн")) return "Накладная";
        if (lower.Contains("договор")) return "Договор";
        if (lower.Contains("счёт") || lower.Contains("счет")) return "Счёт";
        if (lower.Contains("акт")) return "Акт";
        if (lower.Contains("письмо")) return "Письмо";

        return "Прочее";
    }

    private static string? ExtractOwnNumber(string header, string fullText)
    {
        // Приоритет: шапка документа
        var match = HeaderNumberRegex.Match(header);
        if (!match.Success)
        {
            // Иногда номер в первых 3000 символах
            var extended = fullText.Length > 3000 ? fullText[..3000] : fullText;
            match = HeaderNumberRegex.Match(extended);
        }

        if (!match.Success) return null;
        return NormalizeNumber(match.Groups[1].Value);
    }

    private static string? ExtractOwnDate(string header, string fullText)
    {
        var match = DateRegex.Match(header);
        if (!match.Success)
        {
            var extended = fullText.Length > 2000 ? fullText[..2000] : fullText;
            match = DateRegex.Match(extended);
        }

        if (match.Success)
            return NormalizeDate(match.Groups[1].Value, match.Groups[2].Value, match.Groups[3].Value);

        var ru = RussianDateRegex.Match(header);
        if (ru.Success)
        {
            var month = MonthToNumber(ru.Groups[2].Value);
            if (month > 0)
                return NormalizeDate(ru.Groups[1].Value, month.ToString(), ru.Groups[3].Value);
        }

        return null;
    }

    private static List<DocumentReference> ExtractReferences(
        string text,
        string ownType,
        string? ownNumber,
        string? ownDate)
    {
        var list = new List<DocumentReference>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (Match m in ExplicitRefRegex.Matches(text))
        {
            var typeRaw = m.Groups["type"].Value;
            var type = NormalizeTypeName(typeRaw);
            var number = NormalizeNumber(m.Groups["num"].Value);
            if (string.IsNullOrEmpty(number)) continue;

            var dateRaw = m.Groups["date1"].Success
                ? m.Groups["date1"].Value
                : m.Groups["date2"].Success
                    ? m.Groups["date2"].Value
                    : null;

            var date = dateRaw != null ? NormalizeDateString(dateRaw) : null;

            if (string.IsNullOrEmpty(number)) continue;

            // Не добавляем ссылку на самого себя (свой номер и своя дата)
            if (!string.IsNullOrEmpty(ownNumber) &&
                string.Equals(number, ownNumber, StringComparison.OrdinalIgnoreCase) &&
                (string.IsNullOrEmpty(date) || string.IsNullOrEmpty(ownDate) ||
                 string.Equals(date, ownDate, StringComparison.OrdinalIgnoreCase)) &&
                (string.IsNullOrEmpty(type) || string.Equals(type, ownType, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            var key = $"{type}|{number}|{date}";
            if (seen.Add(key))
                list.Add(new DocumentReference { Type = type, Number = number, Date = date });
        }

        foreach (Match m in GenericNumberDateRefRegex.Matches(text))
        {
            var number = NormalizeNumber(m.Groups["num"].Value);
            var date = NormalizeDateString(m.Groups["date"].Value);
            if (string.IsNullOrEmpty(number)) continue;

            if (!string.IsNullOrEmpty(ownNumber) &&
                string.Equals(number, ownNumber, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(date, ownDate, StringComparison.OrdinalIgnoreCase))
                continue;

            var key = $"|{number}|{date}";
            if (seen.Add(key))
                list.Add(new DocumentReference { Type = null, Number = number, Date = date });
        }

        return list;
    }

    public static string NormalizeNumber(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var s = raw.Trim().TrimStart('№', 'N', 'n').Trim();
        // Убираем пробелы внутри номера, приводим к верхнему регистру
        s = Regex.Replace(s, @"\s+", "").ToUpperInvariant();
        return s;
    }

    public static string? NormalizeDateString(string raw)
    {
        var m = DateRegex.Match(raw);
        if (!m.Success) return null;
        return NormalizeDate(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value);
    }

    private static string NormalizeDate(string dayStr, string monthStr, string yearStr)
    {
        int day = int.Parse(dayStr, CultureInfo.InvariantCulture);
        int month = int.Parse(monthStr, CultureInfo.InvariantCulture);
        int year = int.Parse(yearStr, CultureInfo.InvariantCulture);
        if (year < 100) year += 2000;
        return $"{day:00}.{month:00}.{year:0000}";
    }

    private static int MonthToNumber(string monthName)
    {
        var m = monthName.ToLowerInvariant();
        if (m.StartsWith("янв")) return 1;
        if (m.StartsWith("фев")) return 2;
        if (m.StartsWith("мар")) return 3;
        if (m.StartsWith("апр")) return 4;
        if (m == "май" || m == "мая") return 5;
        if (m.StartsWith("июн")) return 6;
        if (m.StartsWith("июл")) return 7;
        if (m.StartsWith("авг")) return 8;
        if (m.StartsWith("сен")) return 9;
        if (m.StartsWith("окт")) return 10;
        if (m.StartsWith("ноя")) return 11;
        if (m.StartsWith("дек")) return 12;
        return 0;
    }

    private static string NormalizeTypeName(string raw)
    {
        var t = raw.ToLowerInvariant();
        if (t.Contains("федеральный закон")) return "Федеральный закон";
        if (t.Contains("постановление")) return "Постановление";
        if (t.Contains("распоряжение")) return "Распоряжение";
        if (t.Contains("приказ")) return "Приказ";
        if (t.Contains("указ")) return "Указ";
        if (t.Contains("акт сверки")) return "Акт сверки";
        if (t.Contains("счет-фактура") || t.Contains("счёт-фактура")) return "Счёт-фактура";
        if (t.Contains("доп")) return "Доп. соглашение";
        if (t.Contains("платеж") || t.Contains("платёж")) return "Платёжное поручение";
        if (t.Contains("спецификац")) return "Спецификация";
        if (t.Contains("накладн")) return "Накладная";
        if (t.Contains("договор")) return "Договор";
        if (t.Contains("счёт") || t.Contains("счет")) return "Счёт";
        if (t.Contains("акт")) return "Акт";
        if (t.Contains("письмо")) return "Письмо";
        return "Прочее";
    }
}