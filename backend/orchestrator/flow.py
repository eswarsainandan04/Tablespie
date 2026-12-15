"""LangChain Runnable workflow orchestrating end-to-end table extraction across all modules."""

from __future__ import annotations

import argparse
from collections.abc import Iterable
import json
from pathlib import Path
import sys
from typing import Any, TypedDict

# pyrefly: ignore[missing-import]
from langchain_core.runnables import (
    Runnable,
    RunnableBranch,
    RunnableLambda,
    RunnablePassthrough,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from orchestrator.agent.table_extractor_agent import (
    TOKENS_CSV_PATH,
    extract_tables_from_crops,
    get_task_token_usage,
)
from services.database import fetch_task_progress, fetch_task_result
from orchestrator.services.decison_router import decison_router
from orchestrator.services.file_inititator import file_initiator
from orchestrator.services.image_croper import image_cropper
from orchestrator.services.image_seperator import image_seperator
from orchestrator.services.table_detector import table_detection
from orchestrator.services.validate_result import validate_result


class WorkflowState(TypedDict, total=False):
    files: list[str]
    database_url: str | None
    tokens_csv_path: str
    max_iterations: int
    task_id: str
    user_id: str | None
    router_output: dict
    page_image: Any
    detection_output: dict | None
    crop_output: dict | None
    extraction_output: dict | None
    validation_output: dict
    pipeline_error: str | None


def _file_initiator_step(state: WorkflowState) -> WorkflowState:
    existing_task_id = state.get("task_id")
    if existing_task_id:
        return state
    task_id = file_initiator(
        state["files"],
        database_url=state.get("database_url"),
        user_id=state.get("user_id"),
    )
    print(f"[file_initiator] task_id={task_id}")
    return {**state, "task_id": task_id}


def _decision_router_step(state: WorkflowState) -> WorkflowState:
    decision = decison_router(
        state["task_id"],
        database_url=state.get("database_url"),
    )
    if decision.get("is_processing_required"):
        details = decision["processing_details"]
        print(
            f"[decison_router] file_id={details['file_id']} "
            f"page={details['target_page_no']}"
        )
    else:
        print("[decison_router] all pages completed.")
    return {
        **state,
        "router_output": decision,
        "page_image": None,
        "crop_output": None,
        "detection_output": None,
        "extraction_output": None,
    }


def _image_seperator_step(state: WorkflowState) -> WorkflowState:
    img = image_seperator(
        state["router_output"],
        database_url=state.get("database_url"),
    )
    print(f"[image_seperator] rendered image size={img.size}")
    return {**state, "page_image": img}


def _table_detector_step(state: WorkflowState) -> WorkflowState:
    task_id = state["task_id"]
    file_id = state["router_output"]["processing_details"]["file_id"]
    detection = table_detection(
        state["page_image"],
        {"task_id": task_id, "file_id": file_id},
        database_url=state.get("database_url"),
    )
    if detection["table_detected"]:
        print(f"[table_detector] detected {detection['no_of_tables']} table(s)")
        return {**state, "detection_output": detection}

    print("[table_detector] 0 tables found; skipped VLM and updated completed_pages")
    return {**state, "detection_output": detection, "page_image": None}


def _image_cropper_step(state: WorkflowState) -> WorkflowState:
    crops = image_cropper(
        state["detection_output"],
        image=state["page_image"],
        database_url=state.get("database_url"),
    )
    print(f"[image_cropper] cropped {len(crops['cropped_images'])} table(s)")
    return {**state, "crop_output": crops, "page_image": None}


def _table_extractor_step(state: WorkflowState) -> WorkflowState:
    tokens_csv = state.get("tokens_csv_path") or str(TOKENS_CSV_PATH)
    extracted = extract_tables_from_crops(
        state["crop_output"],
        tokens_csv_path=tokens_csv,
    )
    if extracted.get("extraction_failed"):
        err_msg = extracted.get("error") or "VLM extraction failed."
        print(f"[table_extractor_agent] stopped: {err_msg}")
        return {
            **state,
            "extraction_output": None,
            "crop_output": None,
            "pipeline_error": err_msg,
        }

    print(
        f"[table_extractor_agent] extracted {len(extracted['tables_html'])} HTML table(s)"
    )
    return {**state, "extraction_output": extracted, "crop_output": None}


def _validate_result_step(state: WorkflowState) -> WorkflowState:
    if state.get("pipeline_error") or not state.get("extraction_output"):
        return state
    details = state["router_output"]["processing_details"]
    payload = dict(state["extraction_output"] or {})
    if not payload.get("tables_bb_info"):
        payload["tables_bb_info"] = (state.get("detection_output") or {}).get(
            "tables_bb_info", []
        )
    payload["page_number"] = details["target_page_no"]
    validation = validate_result(
        payload,
        database_url=state.get("database_url"),
    )
    print(
        f"[validate_result] page={validation['page_number']} "
        f"saved={validation['tables_saved']} "
        f"completed_pages={validation['completed_pages']}"
    )
    return {
        **state,
        "validation_output": validation,
        "detection_output": None,
        "extraction_output": None,
    }


def _has_detected_tables(state: WorkflowState) -> bool:
    return bool((state.get("detection_output") or {}).get("table_detected"))


def build_workflow() -> Runnable:
    """Build and return the LangChain Runnable table-extraction pipeline."""
    file_initiator_runnable = RunnableLambda(_file_initiator_step)
    decision_router_runnable = RunnableLambda(_decision_router_step)
    image_seperator_runnable = RunnableLambda(_image_seperator_step)
    table_detector_runnable = RunnableLambda(_table_detector_step)
    image_cropper_runnable = RunnableLambda(_image_cropper_step)
    table_extractor_runnable = RunnableLambda(_table_extractor_step)
    validate_result_runnable = RunnableLambda(_validate_result_step)

    extraction_branch = RunnableBranch(
        (
            _has_detected_tables,
            image_cropper_runnable
            | table_extractor_runnable
            | validate_result_runnable,
        ),
        RunnablePassthrough(),
    )

    page_pipeline = (
        image_seperator_runnable
        | table_detector_runnable
        | extraction_branch
    )

    def _run_page_loop(state: WorkflowState) -> WorkflowState:
        max_iterations = int(state.get("max_iterations") or 2000)
        current = state
        for _ in range(max_iterations):
            current = decision_router_runnable.invoke(current)
            if not (current.get("router_output") or {}).get("is_processing_required"):
                return current
            current = page_pipeline.invoke(current)
            if current.get("pipeline_error"):
                return current

        raise RuntimeError(
            f"Exceeded max_iterations ({max_iterations}) while processing task "
            f"'{current.get('task_id')}'."
        )

    return file_initiator_runnable | RunnableLambda(_run_page_loop)


def _normalize_inputs(files: str | Path | Iterable[str | Path]) -> list[str]:
    if isinstance(files, (str, Path)):
        return [str(files)]
    return [str(item) for item in files]


def get_task_progress(
    task_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Read live page and per-file progress (without result) for task_id from MySQL."""
    return fetch_task_progress(task_id, database_url=database_url)


def get_task_result(
    task_id: str,
    database_url: str | None = None,
    tokens_csv_path: Path | str = TOKENS_CSV_PATH,
) -> dict | None:
    """Read final task result, file metadata, table counts, and token usage from MySQL."""
    resolved_tokens_csv = str(Path(tokens_csv_path).resolve())
    row_data = fetch_task_result(task_id, database_url=database_url)
    if row_data is None:
        return None

    result_data = row_data["result"]
    files_info = row_data["files_info"]
    if isinstance(result_data, list):
        total_tables_extracted = sum(
            len(file_item.get("pages", []))
            for file_item in result_data
            if isinstance(file_item, dict)
        )
        pages_with_tables = sum(
            len({
                entry.get("page_number")
                for entry in file_item.get("pages", [])
                if isinstance(entry, dict) and entry.get("page_number") is not None
            })
            for file_item in result_data
            if isinstance(file_item, dict)
        )
    else:
        total_tables_extracted = sum(
            len(page.get("tables", []))
            for pages in result_data.values()
            for page in pages
        )
        pages_with_tables = sum(len(pages) for pages in result_data.values())

    token_usage = get_task_token_usage(task_id, csv_path=resolved_tokens_csv)

    return {
        "task_id": task_id,
        "total_files": row_data["total_files"],
        "total_pages": row_data["total_pages"],
        "completed_pages": row_data["completed_pages"],
        "total_tables_extracted": total_tables_extracted,
        "pages_with_tables": pages_with_tables,
        "token_usage": token_usage,
        "files_info": files_info,
        "result": result_data,
    }


def run_workflow(
    files: str | Path | Iterable[str | Path],
    database_url: str | None = None,
    tokens_csv_path: Path | str = TOKENS_CSV_PATH,
    max_iterations: int = 2000,
    task_id: str | None = None,
    user_id: str | None = None,
) -> dict:
    """Execute the full LangChain table-extraction workflow and return final task data from MySQL."""
    file_list = _normalize_inputs(files)
    resolved_tokens_csv = str(Path(tokens_csv_path).resolve())

    resolved_task_id = task_id or file_initiator(
        file_list,
        database_url=database_url,
        user_id=user_id,
    )

    initial_state: WorkflowState = {
        "files": file_list,
        "database_url": database_url,
        "tokens_csv_path": resolved_tokens_csv,
        "max_iterations": max_iterations,
        "task_id": resolved_task_id,
        "user_id": user_id,
    }

    chain = build_workflow()
    pipeline_error: str | None = None

    try:
        final_state = chain.invoke(initial_state)
        resolved_task_id = final_state.get("task_id") or resolved_task_id
        pipeline_error = final_state.get("pipeline_error")
    except Exception as exc:
        print(exc)
        pipeline_error = str(exc)

    if not resolved_task_id:
        raise RuntimeError("Task ID missing after workflow run.")

    snapshot = get_task_result(
        resolved_task_id,
        database_url=database_url,
        tokens_csv_path=resolved_tokens_csv,
    )
    if snapshot is None:
        raise RuntimeError(
            f"Task '{resolved_task_id}' missing from database after workflow run."
        )

    completed_pages = int(snapshot.get("completed_pages") or 0)
    total_pages = int(snapshot.get("total_pages") or 0)
    if pipeline_error:
        status_value = (
            "Partially Successful" if completed_pages > 0 else "failed"
        )
    elif total_pages > 0 and completed_pages < total_pages:
        status_value = (
            "Partially Successful" if completed_pages > 0 else "failed"
        )
    else:
        status_value = "successful"

    snapshot["status"] = status_value
    snapshot["error"] = pipeline_error
    return snapshot


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for running the LangChain table-extraction workflow."""
    parser = argparse.ArgumentParser(
        description="Run the end-to-end LangChain table-extraction workflow."
    )
    parser.add_argument(
        "files",
        nargs="*",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    parser.add_argument(
        "--user-id",
        default=None,
        help="Optional user UUID to record in the extraction table.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    summary = run_workflow(
        args.files,
        database_url=args.database_url,
        user_id=args.user_id,
    )
    pages_skipped = max(0, summary["completed_pages"] - summary["pages_with_tables"])

    print("\n=== WORKFLOW COMPLETE ===")
    token_usage = summary["token_usage"]
    print(
        f"task_id={summary['task_id']} | "
        f"files={summary['total_files']} | "
        f"pages={summary['completed_pages']}/{summary['total_pages']} | "
        f"total_tables_extracted={summary['total_tables_extracted']} | "
        f"pages_with_tables={summary['pages_with_tables']} | "
        f"pages_skipped={pages_skipped}"
    )
    print(
        f"tokens: input={token_usage['input_tokens']} | "
        f"output={token_usage['output_tokens']} | "
        f"total={token_usage['total_tokens']}"
    )
    for idx, file_entry in enumerate(summary["files_info"]):
        fid = file_entry["file_id"]
        if isinstance(summary["result"], list):
            res_entry = summary["result"][idx] if idx < len(summary["result"]) else {}
            table_items = res_entry.get("pages", []) if isinstance(res_entry, dict) else []
            file_tables = len(table_items)
            distinct_pages = sorted(
                {
                    int(item["page_number"])
                    for item in table_items
                    if isinstance(item, dict) and item.get("page_number") is not None
                }
            )
            pages_count = len(distinct_pages)
            page_nums = ", ".join(str(p) for p in distinct_pages) or "none"
        else:
            file_pages = summary["result"].get(fid, [])
            file_tables = sum(len(p.get("tables", [])) for p in file_pages)
            pages_count = len(file_pages)
            page_nums = ", ".join(str(p.get("page_number")) for p in file_pages) or "none"
        print(
            f"  - {file_entry['file_name']} (file_id={fid}): "
            f"{file_tables} table(s) extracted across {pages_count}/{file_entry['no_pages']} page(s) "
            f"[pages: {page_nums}]"
        )
    print(json.dumps(summary["result"], indent=2))
