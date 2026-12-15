"""Version 1 table-extraction API endpoint supporting direct and streaming responses."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
import shutil
import tempfile
from threading import Event, Thread
import time

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
# pyrefly: ignore[missing-import]
from fastapi.concurrency import run_in_threadpool
# pyrefly: ignore[missing-import]
from fastapi.responses import StreamingResponse

from api.endpoints.v1.progress import (
    build_task_summary,
    get_extraction_progress,
    mark_task_completed,
    mark_task_failed,
    mark_task_processing,
)
from orchestrator.flow import get_task_result, run_workflow
from orchestrator.services.file_inititator import (
    IMAGE_EXTENSIONS,
    PDF_EXTENSIONS,
    file_initiator,
)
from services.auth import get_current_user_or_api_key
from services.database import update_task_time_taken
from services.key_management import update_last_used

router = APIRouter(tags=["Extraction"])

ALLOWED_EXTENSIONS = PDF_EXTENSIONS | IMAGE_EXTENSIONS
UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MB chunks to keep RAM usage low
STREAM_POLL_INTERVAL_SECONDS = 0.4


def _cleanup_temp_dir(upload_dir: Path | str | None) -> None:
    """Delete the temporary request directory and all files inside it."""
    if not upload_dir:
        return
    shutil.rmtree(upload_dir, ignore_errors=True)


def _resolve_safe_filename(
    raw_name: str | None,
    index: int,
    used_names: set[str],
) -> str:
    """Validate extension and return a collision-free filename inside the temp dir."""
    candidate = Path(raw_name or "").name
    if not candidate:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded file at index {index} is missing a filename.",
        )

    ext = Path(candidate).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext or '<none>'}' for '{candidate}'. Allowed: {allowed}",
        )

    unique_name = candidate
    if unique_name in used_names:
        stem = Path(candidate).stem
        unique_name = f"{stem}_{index}{ext}"
    used_names.add(unique_name)
    return unique_name


async def _save_uploads_to_temp_dir(
    uploads: list[UploadFile],
) -> tuple[Path, list[Path]]:
    """Stream uploaded files into an isolated OS temp directory for the active request."""
    if not uploads:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one PDF or image file must be uploaded.",
        )

    upload_dir = Path(tempfile.mkdtemp(prefix="table_extract_"))
    saved_paths: list[Path] = []
    used_names: set[str] = set()

    try:
        for idx, upload in enumerate(uploads, start=1):
            try:
                safe_name = _resolve_safe_filename(upload.filename, idx, used_names)
                dest_path = upload_dir / safe_name
                bytes_written = 0

                with dest_path.open("wb") as out_file:
                    while chunk := await upload.read(UPLOAD_CHUNK_SIZE):
                        out_file.write(chunk)
                        bytes_written += len(chunk)

                if bytes_written == 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Uploaded file '{safe_name}' is empty.",
                    )

                saved_paths.append(dest_path)
            finally:
                await upload.close()
    except Exception:
        _cleanup_temp_dir(upload_dir)
        raise

    return upload_dir, saved_paths


def build_final_extract_response(
    snapshot: dict | None,
    elapsed_seconds: float,
    error_message: str | None = None,
) -> dict:
    """Build final /extract response (without task_id) covering failed, partial, and full success."""
    if snapshot is None:
        return {
            "status": "failed",
            "error": error_message or "Table extraction failed.",
        }

    completed_pages = int(snapshot.get("completed_pages") or 0)
    total_pages = int(snapshot.get("total_pages") or 0)
    effective_error = error_message or snapshot.get("error")

    if completed_pages == 0 and (effective_error or total_pages > 0):
        return {
            "status": "failed",
            "error": effective_error or "Table extraction failed before completing any pages.",
        }

    summary = build_task_summary(snapshot, elapsed_seconds)
    result = snapshot.get("result", [])

    if total_pages > 0 and completed_pages != total_pages:
        payload = {
            "status": "Partially Successful",
            "summary": summary,
            "result": result,
        }
        if effective_error:
            payload["error"] = effective_error
        return payload

    return {
        "status": "successful",
        "summary": summary,
        "result": result,
    }


@router.post("/extract")
async def extract_tables(
    files: list[UploadFile] = File(
        ...,
        description="PDF or image files to upload and extract.",
    ),
    streaming_response: bool = Query(
        default=False,
        description="If true, streams live /progress summary updates followed by final summary and result.",
    ),
    current_user: dict = Depends(get_current_user_or_api_key),
):
    """Extract tables and return summary + result (or NDJSON stream when streaming_response=true), without task_id."""
    upload_dir, saved_paths = await _save_uploads_to_temp_dir(files)

    try:
        task_id = await run_in_threadpool(
            file_initiator,
            saved_paths,
            user_id=current_user["user_id"],
        )
    except (ValueError, FileNotFoundError) as exc:
        _cleanup_temp_dir(upload_dir)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        _cleanup_temp_dir(upload_dir)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to initialize extraction task: {exc}",
        ) from exc

    if not streaming_response:
        started_at = time.perf_counter()
        mark_task_processing(task_id)
        try:
            snapshot = await run_in_threadpool(
                run_workflow,
                saved_paths,
                task_id=task_id,
            )
            elapsed = time.perf_counter() - started_at
            err = snapshot.get("error")
            mark_task_completed(task_id, elapsed, error_message=err)
            await run_in_threadpool(update_task_time_taken, task_id, elapsed)
            await run_in_threadpool(
                update_last_used,
                key_hash=current_user.get("api_key_hash"),
            )
            return build_final_extract_response(snapshot, elapsed, err)
        except Exception as exc:
            elapsed = time.perf_counter() - started_at
            mark_task_failed(task_id, str(exc), elapsed)
            await run_in_threadpool(update_task_time_taken, task_id, elapsed)
            partial_snapshot = get_task_result(task_id)
            return build_final_extract_response(partial_snapshot, elapsed, str(exc))
        finally:
            _cleanup_temp_dir(upload_dir)

    done_event = Event()
    worker_outcome: dict = {
        "snapshot": None,
        "elapsed": 0.0,
        "error": None,
    }

    def _stream_worker() -> None:
        started_at = time.perf_counter()
        mark_task_processing(task_id)
        try:
            snapshot = run_workflow(saved_paths, task_id=task_id)
            elapsed = time.perf_counter() - started_at
            err = snapshot.get("error")
            mark_task_completed(task_id, elapsed, error_message=err)
            update_task_time_taken(task_id, elapsed)
            update_last_used(key_hash=current_user.get("api_key_hash"))
            worker_outcome["snapshot"] = snapshot
            worker_outcome["elapsed"] = elapsed
            worker_outcome["error"] = err
        except Exception as exc:
            elapsed = time.perf_counter() - started_at
            mark_task_failed(task_id, str(exc), elapsed)
            update_task_time_taken(task_id, elapsed)
            worker_outcome["snapshot"] = get_task_result(task_id)
            worker_outcome["elapsed"] = elapsed
            worker_outcome["error"] = str(exc)
        finally:
            _cleanup_temp_dir(upload_dir)
            done_event.set()

    Thread(target=_stream_worker, daemon=True).start()

    async def _ndjson_stream():
        last_completed = -1
        while not done_event.is_set():
            progress_payload = await run_in_threadpool(get_extraction_progress, task_id)
            current_completed = int(progress_payload.get("completed_pages") or 0)
            if current_completed != last_completed:
                last_completed = current_completed
                # Only the post-worker final chunk should emit terminal status + summary + result.
                progress_payload["status"] = "processing"
                yield json.dumps(progress_payload) + "\n"
            await asyncio.sleep(STREAM_POLL_INTERVAL_SECONDS)

        final_snapshot = worker_outcome["snapshot"] or await run_in_threadpool(
            get_task_result,
            task_id,
        )
        final_payload = build_final_extract_response(
            final_snapshot,
            float(worker_outcome["elapsed"] or 0.0),
            worker_outcome["error"],
        )
        yield json.dumps(final_payload) + "\n"

    return StreamingResponse(
        _ndjson_stream(),
        media_type="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
