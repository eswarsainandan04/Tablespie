"""Validate extracted HTML tables, save non-empty tables to MySQL, and increment progress."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys

# pyrefly: ignore[missing-import]
from bs4 import BeautifulSoup

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import save_page_tables_and_increment


def _parse_payload(payload: dict | str) -> dict:
    """Accept a dict or JSON string from extract_tables_from_crops."""
    if isinstance(payload, str):
        return json.loads(payload)
    if isinstance(payload, dict):
        return payload
    raise TypeError(f"Expected dict or JSON string, got {type(payload).__name__}.")


def _is_non_empty_table(html: str) -> bool:
    """Return True if html contains a <table> with at least one row/cell."""
    if not isinstance(html, str):
        return False
    compact = re.sub(r"\s+", "", html).lower()
    if not compact or compact == "<table></table>":
        return False

    soup = BeautifulSoup(html, "html.parser")
    table = soup.find("table")
    if table is None:
        return False

    cells = table.find_all(["th", "td"])
    if not cells:
        return False
    return any(cell.get_text(strip=True) for cell in cells)


def _normalize_bbox(raw_bbox: object) -> list[float]:
    """Convert a 4-number bounding box into [x0, y0, x1, y1] floats rounded to 2 decimals."""
    if isinstance(raw_bbox, (list, tuple)) and len(raw_bbox) == 4:
        return [round(float(v), 2) for v in raw_bbox]
    return []


def validate_result(
    payload: dict | str,
    database_url: str | None = None,
) -> dict:
    """Filter empty <table></table> results, pair valid tables with bboxes in MySQL, and increment progress."""
    data = _parse_payload(payload)
    task_id = data.get("task_id")
    file_id = data.get("file_id")
    if not task_id or not file_id:
        raise ValueError("Payload must include 'task_id' and 'file_id'.")

    tables_html = data.get("tables_html") or []
    raw_bboxes = data.get("tables_bb_info") or data.get("bboxes") or []
    valid_entries: list[dict] = []
    for idx, html in enumerate(tables_html):
        if not _is_non_empty_table(html):
            continue
        raw_bbox = raw_bboxes[idx] if idx < len(raw_bboxes) else None
        valid_entries.append(
            {
                "bbox": _normalize_bbox(raw_bbox),
                "html_table": html.strip(),
            }
        )

    raw_page_no = data.get("page_number") or data.get("target_page_no")
    explicit_page_no = int(raw_page_no) if raw_page_no is not None else None

    saved = save_page_tables_and_increment(
        task_id=str(task_id),
        file_id=str(file_id),
        valid_entries=valid_entries,
        explicit_page_number=explicit_page_no,
        database_url=database_url,
    )

    return {
        "status": "page extraction successful",
        "task_id": task_id,
        "file_id": file_id,
        "file_name": saved["file_name"],
        "page_number": saved["page_number"],
        "tables_saved": len(valid_entries),
        "completed_pages": saved["completed_pages"],
    }


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for testing validate_result directly."""
    parser = argparse.ArgumentParser(
        description="Validate extracted HTML tables and save them to MySQL."
    )
    parser.add_argument(
        "result_json",
        nargs="?",
        default=None,
        help="JSON string returned by extract_tables_from_crops (or pipe via stdin).",
    )
    parser.add_argument("--task-id", help="Task UUID (alternative to JSON input).")
    parser.add_argument("--file-id", help="File ID in files_info.")
    parser.add_argument(
        "--html",
        action="append",
        default=[],
        help="Table HTML string (can be passed multiple times).",
    )
    parser.add_argument(
        "--bboxes",
        default="[]",
        help="Optional JSON array of [x0, y0, x1, y1] bounding boxes matching --html.",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    if args.task_id and args.file_id:
        raw_input: dict | str = {
            "task_id": args.task_id,
            "file_id": args.file_id,
            "tables_html": args.html,
            "tables_bb_info": json.loads(args.bboxes),
        }
    elif args.result_json is not None:
        raw_input = args.result_json
    elif not sys.stdin.isatty():
        raw_input = sys.stdin.read()
    else:
        raise SystemExit(
            "Provide result_json, pipe JSON on stdin, or pass --task-id and --file-id."
        )

    output = validate_result(raw_input, database_url=args.database_url)
    print(json.dumps(output, indent=2))
