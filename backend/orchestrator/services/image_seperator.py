"""Extract a single target page from a task's PDF (or image) as an in-memory RGB PIL Image."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

# pyrefly: ignore[missing-import]
import numpy as np
# pyrefly: ignore[missing-import]
from PIL import Image, ImageOps
# pyrefly: ignore[missing-import]
import pypdfium2 as pdfium

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import get_task_file_entry

DEFAULT_DPI = 144


def _parse_payload(router_output: dict | str) -> dict:
    """Accept a dict or JSON string from decison_router."""
    if isinstance(router_output, str):
        return json.loads(router_output)
    if isinstance(router_output, dict):
        return router_output
    raise TypeError(
        f"Expected dict or JSON string, got {type(router_output).__name__}."
    )


def _render_pdf_page(pdf_path: Path, page_no: int, dpi: int) -> Image.Image:
    """Render a 1-based PDF page number into an RGB PIL Image."""
    doc = pdfium.PdfDocument(str(pdf_path))
    try:
        total_pages = len(doc)
        if page_no < 1 or page_no > total_pages:
            raise ValueError(
                f"target_page_no {page_no} out of range (1..{total_pages}) for '{pdf_path.name}'."
            )

        page = doc[page_no - 1]
        try:
            bitmap = page.render(scale=dpi / 72.0, rev_byteorder=True)
            try:
                arr = bitmap.to_numpy()
                if arr.ndim == 2:
                    arr = np.stack([arr, arr, arr], axis=-1)
                elif arr.shape[2] == 4:
                    arr = arr[..., :3]
                return Image.fromarray(np.ascontiguousarray(arr), mode="RGB")
            finally:
                bitmap.close()
        finally:
            page.close()
    finally:
        doc.close()


def _load_image_file(image_path: Path, page_no: int) -> Image.Image:
    """Load an image file into an RGB PIL Image (EXIF-normalized)."""
    if page_no != 1:
        raise ValueError(
            f"target_page_no must be 1 for image file '{image_path.name}', got {page_no}."
        )
    with Image.open(image_path) as img:
        return ImageOps.exif_transpose(img).convert("RGB")


def image_seperator(
    router_output: dict | str,
    database_url: str | None = None,
    dpi: int = DEFAULT_DPI,
) -> Image.Image:
    """Convert the target page specified by decison_router output into an RGB PIL Image."""
    payload = _parse_payload(router_output)

    if not payload.get("is_processing_required", False):
        raise ValueError("is_processing_required is False; no page to extract.")

    task_id = payload["task_id"]
    details = payload.get("processing_details") or {}
    file_id = details.get("file_id")
    target_page_no = int(details["target_page_no"])
    if not file_id:
        raise ValueError("Missing 'processing_details.file_id' in input payload.")

    file_entry = get_task_file_entry(task_id, file_id, database_url=database_url)
    file_path = Path(file_entry["file_path"]).resolve()
    if not file_path.is_file():
        raise FileNotFoundError(f"Source file not found: {file_path}")

    file_type = file_entry.get("file_type")
    if file_type == "pdf" or payload.get("is_image_seperator_required", False):
        return _render_pdf_page(file_path, target_page_no, dpi=dpi)

    return _load_image_file(file_path, target_page_no)


image_separator = image_seperator


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for testing image_seperator directly."""
    parser = argparse.ArgumentParser(
        description="Render the target page from decison_router JSON as an RGB image."
    )
    parser.add_argument(
        "router_json",
        nargs="?",
        default=None,
        help="JSON string returned by decison_router (or pipe JSON via stdin).",
    )
    parser.add_argument("--task-id", help="Task UUID (alternative to router_json).")
    parser.add_argument("--file-id", help="File ID inside files_info.")
    parser.add_argument(
        "--page",
        type=int,
        default=1,
        help="1-based target page number (default: 1).",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    parser.add_argument(
        "--dpi",
        type=int,
        default=DEFAULT_DPI,
        help=f"DPI used when rendering PDF pages (default: {DEFAULT_DPI}).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    if args.task_id and args.file_id:
        router_input: dict | str = {
            "task_id": args.task_id,
            "is_processing_required": True,
            "processing_details": {
                "file_id": args.file_id,
                "target_page_no": args.page,
            },
            "is_image_seperator_required": True,
        }
    elif args.router_json is not None:
        router_input = args.router_json
    elif not sys.stdin.isatty():
        router_input = sys.stdin.read()
    else:
        raise SystemExit(
            "Provide router_json, pipe JSON on stdin, or pass --task-id and --file-id."
        )

    img = image_seperator(
        router_input,
        database_url=args.database_url,
        dpi=args.dpi,
    )
    print(f"Rendered image: mode={img.mode}, size={img.size}")
