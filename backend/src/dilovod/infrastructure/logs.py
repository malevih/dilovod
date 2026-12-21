"""Technical log: one JSON line per event, to stdout (docker logs) and to rotating files.

What goes in: time, level, where (logger), request id, who (login), method, path,
status, duration, the error with its traceback. What never goes in: request bodies,
passwords, document text or values — only ids, file names and our own messages.

The request id is also sent back to the browser (X-Request-ID) and shown in the
«внутрішня помилка» message, so a person can tell the developer which line to look at.
"""

from __future__ import annotations

import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

request_id: ContextVar[str] = ContextVar("request_id", default="-")
login: ContextVar[str] = ContextVar("login", default="-")

FILE_SIZE = 5 * 1024 * 1024  # 5 MB a file…
FILES_KEPT = 10  # …and the last 10 of them: at most ~55 MB


class JsonLines(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        line: dict[str, object] = {
            "at": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "where": record.name,
            "request": request_id.get(),
            "user": login.get(),
            "msg": record.getMessage(),
        }
        line.update(getattr(record, "extra_fields", {}))
        if record.exc_info:
            line["error"] = self.formatException(record.exc_info)
        return json.dumps(line, ensure_ascii=False, default=str)


def setup_logging(log_dir: Path | None, level: str = "INFO") -> None:
    """Called once at start; a log folder that cannot be written only costs the files."""
    formatter = JsonLines()
    handlers: list[logging.Handler] = [logging.StreamHandler(sys.stdout)]
    problem = ""
    if log_dir is not None:
        try:
            log_dir.mkdir(parents=True, exist_ok=True)
            handlers.append(
                RotatingFileHandler(
                    log_dir / "dilovod.log",
                    maxBytes=FILE_SIZE,
                    backupCount=FILES_KEPT,
                    encoding="utf-8",
                )
            )
        except OSError as exc:
            problem = f"log folder {log_dir} is not writable ({exc}); logging to stdout only"
    root = logging.getLogger()
    root.handlers.clear()
    for handler in handlers:
        handler.setFormatter(formatter)
        root.addHandler(handler)
    root.setLevel(level)
    logging.getLogger("uvicorn.access").disabled = True  # our middleware logs every request
    if problem:
        logging.getLogger("dilovod").warning(problem)


def fields(**values: object) -> dict[str, object]:
    """``log.info("...", extra=fields(status=200))`` -> extra keys in the JSON line."""
    return {"extra_fields": values}
