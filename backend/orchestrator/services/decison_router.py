"""Route a task to the next pending file and page based on MySQL database progress."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import get_task_routing_info


def _find_next_pending_file(files_info: list[dict]) -> dict | None:
    """Return the first file record in queue order that still has pending pages."""
    for file_entry in files_info:
        if file_entry.get("is_completed", False):
            continue
        file_total_pages = int(
            file_entry.get("no_pages", file_entry.get("total_pages", 0))
        )
        file_completed = int(file_entry.get("completed_pages", 0))
        if file_completed < file_total_pages:
            return file_entry
    return None


def decison_router(task_id: str, database_url: str | None = None) -> dict:
    """Inspect a task row in MySQL and decide the next file/page to process."""
    row = get_task_routing_info(task_id, database_url=database_url)
    if row is None:
        raise ValueError(f"Task not found: {task_id}")

    db_task_id = row["task_id"]
    total_pages = row["total_pages"]
    completed_pages = row["completed_pages"]
    if completed_pages >= total_pages:
        return {
            "task_id": db_task_id,
            "is_processing_required": False,
        }

    files_info = row["files_info"]
    next_file = _find_next_pending_file(files_info)
    if next_file is None:
        return {
            "task_id": db_task_id,
            "is_processing_required": False,
        }

    target_page_no = int(next_file.get("completed_pages", 0)) + 1
    is_image_seperator_required = next_file.get("file_type") == "pdf"

    return {
        "task_id": db_task_id,
        "is_processing_required": True,
        "processing_details": {
            "file_id": next_file["file_id"],
            "target_page_no": target_page_no,
        },
        "is_image_seperator_required": is_image_seperator_required,
    }


decision_router = decison_router


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for routing the next page of a task."""
    parser = argparse.ArgumentParser(
        description="Determine the next file and page to process for a given task_id."
    )
    parser.add_argument("task_id", help="UUID of the task in the tasks table.")
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    decision = decison_router(args.task_id, database_url=args.database_url)
    print(json.dumps(decision, indent=2))
