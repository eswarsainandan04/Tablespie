"""Initiate a table-extraction task for one or more PDF/image files."""

from __future__ import annotations

import argparse
from collections.abc import Iterable
from pathlib import Path
import sys
import uuid

# pyrefly: ignore[missing-import]
from PIL import Image
# pyrefly: ignore[missing-import]
import pypdfium2 as pdfium

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import insert_task

PDF_EXTENSIONS = {".pdf"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}


def _normalize_files(files: str | Path | Iterable[str | Path]) -> list[Path]:
    """Normalize a single file or iterable of files into resolved Paths."""
    if isinstance(files, (str, Path)):
        raw_items = [files]
    else:
        raw_items = list(files)

    if not raw_items:
        raise ValueError("At least one PDF or image file must be provided.")

    return [Path(item).resolve() for item in raw_items]


def _inspect_file(file_path: Path) -> dict:
    """Validate an input file and return its metadata entry for files_info."""
    if not file_path.is_file():
        raise FileNotFoundError(f"File not found: {file_path}")

    ext = file_path.suffix.lower()
    if ext in PDF_EXTENSIONS:
        file_type = "pdf"
        doc = pdfium.PdfDocument(str(file_path))
        try:
            no_pages = len(doc)
        finally:
            doc.close()
        if no_pages < 1:
            raise ValueError(f"PDF has no pages: {file_path}")
    elif ext in IMAGE_EXTENSIONS:
        file_type = "image"
        with Image.open(file_path) as img:
            img.verify()
        no_pages = 1
    else:
        allowed = ", ".join(sorted(PDF_EXTENSIONS | IMAGE_EXTENSIONS))
        raise ValueError(
            f"Unsupported file type '{ext or '<none>'}' for '{file_path.name}'. "
            f"Allowed types: {allowed}"
        )

    return {
        "file_id": uuid.uuid4().hex[:12],
        "file_name": file_path.name,
        "file_path": str(file_path),
        "file_size": file_path.stat().st_size,
        "file_type": file_type,
        "no_pages": no_pages,
        "completed_pages": 0,
        "is_completed": False,
    }


def file_initiator(
    files: str | Path | Iterable[str | Path],
    database_url: str | None = None,
    user_id: str | None = None,
) -> str:
    """Inspect files, create a new task record in MySQL, and return task_id."""
    paths = _normalize_files(files)
    files_info = [_inspect_file(path) for path in paths]

    total_files = len(files_info)
    total_pages = sum(item["no_pages"] for item in files_info)
    completed_pages = 0
    task_id = str(uuid.uuid4())
    initial_result = [
        {"file_name": item["file_name"], "pages": []}
        for item in files_info
    ]

    insert_task(
        task_id=task_id,
        total_files=total_files,
        total_pages=total_pages,
        completed_pages=completed_pages,
        files_info=files_info,
        initial_result=initial_result,
        database_url=database_url,
        user_id=user_id,
    )
    return task_id


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for initiating a task from one or more files."""
    parser = argparse.ArgumentParser(
        description="Initialize a table-extraction task for PDF and/or image files."
    )
    parser.add_argument(
        "files",
        nargs="+",
        help="One or more PDF or image file paths.",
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
    created_task_id = file_initiator(
        args.files,
        database_url=args.database_url,
        user_id=args.user_id,
    )
    print(created_task_id)
