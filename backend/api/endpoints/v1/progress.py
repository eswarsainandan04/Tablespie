"""Version 1 live progress endpoint returning page and per-file completion summary."""

from __future__ import annotations

from threading import Lock
import time

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, HTTPException, status

from orchestrator.flow import get_task_progress

router = APIRouter(tags=["Progress"])

_RUNTIME_LOCK = Lock()
_TASK_RUNTIME: dict[str, dict] = {}


def mark_task_processing(task_id: str) -> None:
    """Record in-memory start time and status for an active task."""
    with _RUNTIME_LOCK:
        _TASK_RUNTIME[task_id] = {
            "status": "processing",
            "started_at": time.perf_counter(),
            "elapsed_seconds": 0.0,
            "error": None,
        }


def mark_task_completed(
    task_id: str,
    elapsed_seconds: float,
    error_message: str | None = None,
) -> None:
    """Record completion or partial-completion state for a task."""
    with _RUNTIME_LOCK:
        entry = _TASK_RUNTIME.get(task_id) or {}
        _TASK_RUNTIME[task_id] = {
            "status": "stopped" if error_message else "completed",
            "started_at": entry.get("started_at"),
            "elapsed_seconds": round(elapsed_seconds, 2),
            "error": error_message,
        }


def mark_task_failed(task_id: str, error_message: str, elapsed_seconds: float) -> None:
    """Record failure details for a task without altering database schema."""
    with _RUNTIME_LOCK:
        entry = _TASK_RUNTIME.get(task_id) or {}
        _TASK_RUNTIME[task_id] = {
            "status": "failed",
            "started_at": entry.get("started_at"),
            "elapsed_seconds": round(elapsed_seconds, 2),
            "error": error_message,
        }


def get_runtime_task_state(task_id: str) -> dict | None:
    """Return a shallow copy of the in-memory runtime state for task_id, if present."""
    with _RUNTIME_LOCK:
        entry = _TASK_RUNTIME.get(task_id)
        return dict(entry) if entry is not None else None


def build_task_summary(snapshot: dict, elapsed_seconds: float) -> dict:
    """Format snapshot fields into the final summary object (without file_path, file_id, task_id, or token_usage)."""
    total_pages = int(snapshot.get("total_pages") or 0)
    pages_with_tables = int(snapshot.get("pages_with_tables") or 0)

    files_summary = [
        {
            "file_name": item.get("file_name"),
            "file_size": item.get("file_size"),
            "file_type": item.get("file_type"),
            "no_pages": item.get("no_pages"),
            "completed_pages": item.get("completed_pages"),
            "is_completed": item.get("is_completed"),
        }
        for item in (snapshot.get("files_info") or [])
    ]

    return {
        "total_files": snapshot.get("total_files", 0),
        "total_pages": total_pages,
        "completed_pages": snapshot.get("completed_pages", 0),
        "pages_with_tables": pages_with_tables,
        "pages_skipped": max(total_pages - pages_with_tables, 0),
        "total_tables_extracted": snapshot.get("total_tables_extracted", 0),
        "processing_time_seconds": round(elapsed_seconds, 2),
        "files": files_summary,
    }


@router.get("/progress/{task_id}")
def get_extraction_progress(task_id: str) -> dict:
    """Return live page-by-page and file-by-file progress summary without result or task_id."""
    progress = get_task_progress(task_id)
    if progress is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task progress not found.",
        )

    completed_pages = progress["completed_pages"]
    total_pages = progress["total_pages"]
    runtime = get_runtime_task_state(task_id)

    if runtime is not None and runtime["status"] in {"failed", "stopped"}:
        if completed_pages == 0:
            live_status = "failed"
        elif total_pages > 0 and completed_pages < total_pages:
            live_status = "Partially Successful"
        else:
            live_status = "successful"
    elif total_pages > 0 and completed_pages >= total_pages:
        live_status = "successful"
    else:
        live_status = "processing"

    return {
        "status": live_status,
        "total_files": progress["total_files"],
        "total_pages": total_pages,
        "completed_pages": completed_pages,
        "progress_percent": progress["progress_percent"],
        "files": progress["files"],
    }
