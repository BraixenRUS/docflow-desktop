using DocFlow.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace DocFlow.Api.Controllers;

[ApiController]
[Route("api/links")]
public class GraphController : ControllerBase
{
    private readonly TaskQueue _queue;
    public GraphController(TaskQueue queue) => _queue = queue;

    // GET /api/links — связи между документами.
    // Сейчас связи создаются эвристикой по именам файлов (имитация,
    // см. Worker.FindLinks и комментарий в DocumentLink.cs).
    [HttpGet]
    public IActionResult List() => Ok(_queue.Links());
}