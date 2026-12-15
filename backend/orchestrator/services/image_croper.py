"""Crop detected table bounding boxes from a page image in memory."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys

# pyrefly: ignore[missing-import]
from PIL import Image, ImageOps

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import get_task_file_entry
from orchestrator.services.image_seperator import DEFAULT_DPI, image_seperator

DEFAULT_PADDING = 10


def _parse_payload(payload: dict | str) -> dict:
    """Accept a dict or JSON string from table_detection."""
    if isinstance(payload, str):
        return json.loads(payload)
    if isinstance(payload, dict):
        return payload
    raise TypeError(f"Expected dict or JSON string, got {type(payload).__name__}.")


def _resolve_page_image(
    data: dict,
    image: Image.Image | str | Path | None,
    database_url: str | None,
    dpi: int,
) -> Image.Image:
    """Return an RGB PIL Image from the provided image or by fetching the task page."""
    if isinstance(image, Image.Image):
        return ImageOps.exif_transpose(image).convert("RGB")
    if isinstance(image, (str, Path)):
        img_path = Path(image).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Image not found: {img_path}")
        with Image.open(img_path) as opened:
            return ImageOps.exif_transpose(opened).convert("RGB")
    if image is not None:
        raise TypeError(f"Expected PIL.Image.Image or path, got {type(image).__name__}.")

    task_id = data.get("task_id")
    file_id = data.get("file_id")
    if not task_id or not file_id:
        raise ValueError(
            "Payload must include 'task_id' and 'file_id' when image is not passed."
        )

    target_page_no = data.get("target_page_no")
    is_pdf = None
    if target_page_no is None:
        entry = get_task_file_entry(
            str(task_id),
            str(file_id),
            database_url=database_url,
        )
        target_page_no = int(entry.get("completed_pages", 0)) + 1
        is_pdf = entry.get("file_type") == "pdf"

    router_payload = {
        "task_id": task_id,
        "is_processing_required": True,
        "processing_details": {
            "file_id": file_id,
            "target_page_no": int(target_page_no),
        },
        "is_image_seperator_required": True if is_pdf is None else is_pdf,
    }
    return image_seperator(router_payload, database_url=database_url, dpi=dpi)


def image_cropper(
    payload: dict | str,
    image: Image.Image | str | Path | None = None,
    database_url: str | None = None,
    padding: int = DEFAULT_PADDING,
    dpi: int = DEFAULT_DPI,
) -> dict:
    """Crop each table bounding box and return task_id, file_id, and cropped_images."""
    data = _parse_payload(payload)
    task_id = data.get("task_id")
    file_id = data.get("file_id")
    bboxes = data.get("tables_bb_info") or []
    if not data.get("table_detected", bool(bboxes)) or not bboxes:
        return {
            "task_id": task_id,
            "file_id": file_id,
            "cropped_images": [],
            "tables_bb_info": [],
        }

    rgb_image = _resolve_page_image(
        data,
        image=image,
        database_url=database_url,
        dpi=dpi,
    )
    width, height = rgb_image.size
    pad = max(0, int(padding))

    cropped_images: list[Image.Image] = []
    kept_bboxes: list[list[float]] = []
    for bbox in bboxes:
        if len(bbox) != 4:
            raise ValueError(f"Expected 4 coordinates [x0, y0, x1, y1], got: {bbox}")
        x0, y0, x1, y1 = [float(v) for v in bbox]
        left = max(0, min(width, math.floor(min(x0, x1)) - pad))
        top = max(0, min(height, math.floor(min(y0, y1)) - pad))
        right = max(0, min(width, math.ceil(max(x0, x1)) + pad))
        bottom = max(0, min(height, math.ceil(max(y0, y1)) + pad))
        if right <= left or bottom <= top:
            continue
        cropped_images.append(rgb_image.crop((left, top, right, bottom)))
        kept_bboxes.append([round(v, 2) for v in (x0, y0, x1, y1)])

    return {
        "task_id": task_id,
        "file_id": file_id,
        "cropped_images": cropped_images,
        "tables_bb_info": kept_bboxes,
    }


image_croper = image_cropper


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for cropping table regions from detection JSON."""
    parser = argparse.ArgumentParser(
        description="Crop detected table bounding boxes into in-memory PIL Images."
    )
    parser.add_argument(
        "detection_json",
        nargs="?",
        default=None,
        help="JSON string returned by table_detection (or pipe JSON via stdin).",
    )
    parser.add_argument(
        "--image",
        type=Path,
        default=None,
        help="Optional path to page image (resolved from task_id/file_id if omitted).",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    parser.add_argument(
        "--padding",
        type=int,
        default=DEFAULT_PADDING,
        help=f"Pixels of padding around each bbox (default: {DEFAULT_PADDING}).",
    )
    parser.add_argument(
        "--dpi",
        type=int,
        default=DEFAULT_DPI,
        help=f"DPI if rendering PDF page from task_id/file_id (default: {DEFAULT_DPI}).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    if args.detection_json is not None:
        raw_input: dict | str = args.detection_json
    elif not sys.stdin.isatty():
        raw_input = sys.stdin.read()
    else:
        raise SystemExit("Provide detection_json or pipe table_detection JSON on stdin.")

    result = image_cropper(
        raw_input,
        image=args.image,
        database_url=args.database_url,
        padding=args.padding,
        dpi=args.dpi,
    )
    crops = result["cropped_images"]
    print(f"task_id={result['task_id']}, file_id={result['file_id']}")
    print(f"Cropped {len(crops)} table image(s):")
    for idx, crop in enumerate(crops, start=1):
        print(f"  Table #{idx}: mode={crop.mode}, size={crop.size}")
