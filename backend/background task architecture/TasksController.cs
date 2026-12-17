using DocFlow.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace DocFlow.Api.Controllers;

[ApiController]
[Route("api/tasks")]
public class TasksController : ControllerBase
{
    private readonly TaskQueue _queue;

    private static readonly string[] AllowedExtensions =
        { ".pdf", ".docx", ".jpeg", ".jpg", ".png" };

    public TasksController(TaskQueue queue) => _queue = queue;

    [HttpPost]
    public async Task<IActionResult> Create(IFormFile? file)
    {
        if (file is null || file.Length == 0)
            return BadRequest(new { message = "Файл не передан или пустой." });

        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!AllowedExtensions.Contains(ext))
            return BadRequest(new { message = "Формат не поддерживается. Допустимы: PDF, DOCX, JPEG, PNG." });

        var task = _queue.Create(file.FileName);

        var uploadsDir = Path.Combine(AppContext.BaseDirectory, "uploads");
        Directory.CreateDirectory(uploadsDir);

        var storedPath = Path.Combine(uploadsDir, $"{task.Id}{ext}");
        await using (var stream = System.IO.File.Create(storedPath))
        {
            await file.CopyToAsync(stream);
        }

        _queue.SetFilePath(task.Id, storedPath);
        _queue.Enqueue(task.Id);

        return Accepted(new { task.Id, task.Status });
    }

    [HttpGet("{id:guid}")]
    public IActionResult Get(Guid id)
    {
        var task = _queue.Get(id);
        if (task is null) return NotFound();
        return Ok(task);
    }

    [HttpGet]
    public IActionResult List() => Ok(_queue.All());

    [HttpDelete("{id:guid}")]
    public IActionResult Delete(Guid id)
    {
        var deleted = _queue.Delete(id);
        return deleted ? NoContent() : NotFound();
    }
}