using DocFlow.Api.Services;
using DocFlow.Api.Workers;
using DocumentPipeline.Abstractions;
using DocumentPipeline.Ocr;
using DocumentPipeline.Pipeline;

var builder = WebApplication.CreateBuilder(args);

// Явно слушаем 5000 — туда смотрит прокси Vite
builder.WebHost.UseUrls("http://localhost:5000");

// Подхватываем appsettings.json из выходной папки (скопирован из DocumentPipeline)
builder.Configuration.AddJsonFile(
    Path.Combine(AppContext.BaseDirectory, "appsettings.json"),
    optional: true,
    reloadOnChange: false);

var tessDataPath = Path.Combine(
    AppContext.BaseDirectory,
    builder.Configuration["Ocr:TessDataPath"] ?? "tessdata");

IOcrEngine ocr = builder.Configuration["Ocr:Backend"] switch
{
    "Paddle" => new PaddleOcrEngine(
        useGpu: bool.Parse(builder.Configuration["Ocr:UseGpu"] ?? "false")),
    _ => new TesseractOcrEngine(
        tessDataPath,
        builder.Configuration["Ocr:Language"] ?? "rus+eng"),
};

builder.Services.AddSingleton(ocr);
builder.Services.AddSingleton<DocumentExtractionPipeline>();

builder.Services.AddControllers();
builder.Services.AddSingleton<TaskQueue>();
builder.Services.AddHostedService<Worker>();

var app = builder.Build();

app.MapControllers();
app.Run();