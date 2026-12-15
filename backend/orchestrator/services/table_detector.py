"""Detect table bounding boxes in a page image using PP-DocLayout_plus-L (ONNX) and update DB progress."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

# pyrefly: ignore[missing-import]
from dotenv import load_dotenv
# pyrefly: ignore[missing-import]
import numpy as np
# pyrefly: ignore[missing-import]
import onnxruntime as ort
# pyrefly: ignore[missing-import]
from PIL import Image, ImageOps

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import increment_completed_pages

ENV_PATH = PROJECT_ROOT / ".env"

_SESSION: ort.InferenceSession | None = None
_SESSION_MODEL_PATH: Path | None = None


def _require_env(name: str, env_path: Path) -> str:
    """Read a required non-empty environment variable loaded from .env."""
    val = os.getenv(name, "").strip()
    if not val:
        raise ValueError(f"Missing required environment variable {name} in {env_path}")
    return val


def _parse_bool(raw: str, name: str) -> bool:
    """Parse a boolean setting from .env."""
    lowered = raw.strip().lower()
    if lowered in {"1", "true", "yes", "on"}:
        return True
    if lowered in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"Invalid boolean for {name}: '{raw}'")


def _load_detector_config(env_path: Path | str = ENV_PATH) -> dict:
    """Load pp_doclayout_plus_L.onnx and threshold settings from .env."""
    resolved_env = Path(env_path).resolve()
    load_dotenv(resolved_env, override=False)

    raw_model_path = _require_env("ONNX_MODEL_PATH", resolved_env)
    model_path = Path(raw_model_path)
    if not model_path.is_absolute():
        model_path = PROJECT_ROOT / model_path

    providers = [
        p.strip()
        for p in _require_env("ORT_PROVIDERS", resolved_env).split(",")
        if p.strip()
    ]
    if not providers:
        raise ValueError(f"ORT_PROVIDERS must list at least one provider in {resolved_env}")

    return {
        "default_threshold": float(_require_env("DEFAULT_THRESHOLD", resolved_env)),
        "model_path": model_path.resolve(),
        "input_size": int(_require_env("ONNX_INPUT_SIZE", resolved_env)),
        "table_class_id": int(_require_env("TABLE_CLASS_ID", resolved_env)),
        "providers": providers,
        "enable_cpu_mem_arena": _parse_bool(
            _require_env("ORT_ENABLE_CPU_MEM_ARENA", resolved_env),
            "ORT_ENABLE_CPU_MEM_ARENA",
        ),
        "enable_mem_pattern": _parse_bool(
            _require_env("ORT_ENABLE_MEM_PATTERN", resolved_env),
            "ORT_ENABLE_MEM_PATTERN",
        ),
        "intra_op_num_threads": int(_require_env("ORT_INTRA_OP_NUM_THREADS", resolved_env)),
        "inter_op_num_threads": int(_require_env("ORT_INTER_OP_NUM_THREADS", resolved_env)),
        "nms_iou_threshold": float(_require_env("NMS_IOU_THRESHOLD", resolved_env)),
        "nms_containment_threshold": float(
            _require_env("NMS_CONTAINMENT_THRESHOLD", resolved_env)
        ),
    }


def _get_session(
    model_path: Path | str | None = None,
    config: dict | None = None,
) -> ort.InferenceSession:
    """Lazily load and cache the local pp_doclayout_plus_L.onnx session using .env settings."""
    global _SESSION, _SESSION_MODEL_PATH
    cfg = config if config is not None else _load_detector_config()
    resolved_model = Path(model_path or cfg["model_path"]).resolve()

    if _SESSION is not None and _SESSION_MODEL_PATH == resolved_model:
        return _SESSION

    if not resolved_model.is_file():
        raise FileNotFoundError(f"ONNX model not found: {resolved_model}")

    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    opts.enable_cpu_mem_arena = cfg["enable_cpu_mem_arena"]
    opts.enable_mem_pattern = cfg["enable_mem_pattern"]
    opts.intra_op_num_threads = cfg["intra_op_num_threads"]
    opts.inter_op_num_threads = cfg["inter_op_num_threads"]
    _SESSION = ort.InferenceSession(
        str(resolved_model),
        sess_options=opts,
        providers=cfg["providers"],
    )
    _SESSION_MODEL_PATH = resolved_model
    return _SESSION


def _target_hw(session: ort.InferenceSession, fallback_size: int) -> tuple[int, int]:
    """Read expected (H, W) from the ONNX image input if static, else use ONNX_INPUT_SIZE."""
    for inp in session.get_inputs():
        if "image" in inp.name.lower() or len(inp.shape) == 4:
            shape = inp.shape
            if (
                len(shape) == 4
                and isinstance(shape[2], int)
                and isinstance(shape[3], int)
                and shape[2] > 0
                and shape[3] > 0
            ):
                return int(shape[2]), int(shape[3])
    return fallback_size, fallback_size


def _preprocess(
    rgb_image: Image.Image, target_h: int, target_w: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Resize to target_w x target_h and scale RGB to [0, 1] per pp_doclayout_plus_L inference.yml."""
    orig_w, orig_h = rgb_image.size
    resized = rgb_image.resize((target_w, target_h), Image.Resampling.BICUBIC)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    image_tensor = np.expand_dims(np.transpose(arr, (2, 0, 1)), axis=0).astype(
        np.float32
    )
    im_shape = np.array([[float(target_h), float(target_w)]], dtype=np.float32)
    scale_factor = np.array(
        [[target_h / float(orig_h), target_w / float(orig_w)]], dtype=np.float32
    )
    return image_tensor, im_shape, scale_factor


def _suppress_overlapping(
    boxes: list[dict],
    iou_thresh: float,
    containment_thresh: float,
) -> list[dict]:
    """Keep highest-scoring table boxes and drop overlapping duplicate detections."""
    sorted_boxes = sorted(boxes, key=lambda b: b["score"], reverse=True)
    kept: list[dict] = []
    for cand in sorted_boxes:
        cx0, cy0, cx1, cy1 = cand["bbox"]
        c_area = max(0.0, cx1 - cx0) * max(0.0, cy1 - cy0)
        overlaps = False
        for prev in kept:
            px0, py0, px1, py1 = prev["bbox"]
            p_area = max(0.0, px1 - px0) * max(0.0, py1 - py0)
            ix0, iy0 = max(cx0, px0), max(cy0, py0)
            ix1, iy1 = min(cx1, px1), min(cy1, py1)
            inter = max(0.0, ix1 - ix0) * max(0.0, iy1 - iy0)
            union = c_area + p_area - inter
            min_area = min(c_area, p_area)
            if (union > 0 and inter / union >= iou_thresh) or (
                min_area > 0 and inter / min_area >= containment_thresh
            ):
                overlaps = True
                break
        if not overlaps:
            kept.append(cand)
    kept.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))
    return kept


def detect_table_bboxes(
    rgb_image: Image.Image,
    threshold: float | None = None,
) -> list[dict]:
    """Run pp_doclayout_plus_L.onnx inference and return filtered, deduplicated table bboxes."""
    cfg = _load_detector_config()
    score_threshold = cfg["default_threshold"] if threshold is None else float(threshold)
    session = _get_session(config=cfg)
    target_h, target_w = _target_hw(session, cfg["input_size"])
    image_tensor, im_shape, scale_factor = _preprocess(rgb_image, target_h, target_w)

    feed: dict[str, np.ndarray] = {}
    for inp in session.get_inputs():
        lname = inp.name.lower()
        if "im_shape" in lname:
            feed[inp.name] = im_shape
        elif "scale_factor" in lname:
            feed[inp.name] = scale_factor
        elif "image" in lname or len(inp.shape) == 4 or inp.name == "x":
            feed[inp.name] = image_tensor

    outputs = session.run(None, feed)
    if not outputs:
        return []

    preds = np.asarray(outputs[0])
    if preds.ndim == 3 and preds.shape[0] == 1:
        preds = preds[0]
    if preds.ndim != 2 or preds.size == 0:
        return []

    if preds.shape[1] == 6:
        cls_col, score_col, box_start = 0, 1, 2
    elif preds.shape[1] == 7:
        cls_col, score_col, box_start = 1, 2, 3
    else:
        raise RuntimeError(f"Unexpected ONNX output shape: {preds.shape}")

    table_class_id = cfg["table_class_id"]
    width, height = rgb_image.size
    raw_tables: list[dict] = []
    for row in preds:
        cls_id = int(round(float(row[cls_col])))
        score = float(row[score_col])
        if cls_id != table_class_id or score < score_threshold:
            continue
        x0, y0, x1, y1 = [float(v) for v in row[box_start : box_start + 4]]
        left, right = sorted(
            (max(0.0, min(float(width), x0)), max(0.0, min(float(width), x1)))
        )
        top, bottom = sorted(
            (max(0.0, min(float(height), y0)), max(0.0, min(float(height), y1)))
        )
        if right - left < 10 or bottom - top < 10:
            continue
        raw_tables.append({"bbox": [left, top, right, bottom], "score": score})

    return _suppress_overlapping(
        raw_tables,
        iou_thresh=cfg["nms_iou_threshold"],
        containment_thresh=cfg["nms_containment_threshold"],
    )


def _parse_payload(payload: dict | str) -> tuple[str, str]:
    """Extract (task_id, file_id) from a dict or JSON string."""
    if isinstance(payload, str):
        data = json.loads(payload)
    elif isinstance(payload, dict):
        data = payload
    else:
        raise TypeError(f"Expected dict or JSON string, got {type(payload).__name__}.")

    task_id = data.get("task_id")
    file_id = data.get("file_id") or (data.get("processing_details") or {}).get("file_id")
    if not task_id or not file_id:
        raise ValueError("Payload must include 'task_id' and 'file_id'.")
    return str(task_id), str(file_id)


def _to_rgb_pil(image: Image.Image | str | Path) -> Image.Image:
    """Ensure input image is an EXIF-normalized RGB PIL Image."""
    if isinstance(image, (str, Path)):
        img_path = Path(image).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Image not found: {img_path}")
        with Image.open(img_path) as opened:
            return ImageOps.exif_transpose(opened).convert("RGB")
    if isinstance(image, Image.Image):
        return ImageOps.exif_transpose(image).convert("RGB")
    raise TypeError(f"Expected PIL.Image.Image or path, got {type(image).__name__}.")


def table_detection(
    image: Image.Image | str | Path,
    payload: dict | str,
    database_url: str | None = None,
    threshold: float | None = None,
) -> dict:
    """Detect tables using PP-DocLayout_plus-L; increment completed_pages if none, else return bbox info."""
    task_id, file_id = _parse_payload(payload)
    rgb_image = _to_rgb_pil(image)

    tables = detect_table_bboxes(
        rgb_image,
        threshold=threshold,
    )
    if not tables:
        increment_completed_pages(task_id, file_id, database_url=database_url)
        return {
            "task_id": task_id,
            "file_id": file_id,
            "table_detected": False,
            "no_of_tables": 0,
            "tables_bb_info": [],
        }

    tables_bb_info = [tuple(round(v, 2) for v in table["bbox"]) for table in tables]
    return {
        "task_id": task_id,
        "file_id": file_id,
        "table_detected": True,
        "no_of_tables": len(tables_bb_info),
        "tables_bb_info": tables_bb_info,
    }


table_detector = table_detection


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for testing table_detection on an image."""
    parser = argparse.ArgumentParser(
        description="Detect table bounding boxes for a task/file page image."
    )
    parser.add_argument("image_path", type=Path, help="Path to page image.")
    parser.add_argument("--task-id", required=True, help="Task UUID.")
    parser.add_argument("--file-id", required=True, help="File ID in files_info.")
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional MySQL DATABASE_URL override (defaults to .env DATABASE_URL).",
    )
    parser.add_argument(
        "--threshold",
        type=float,
        default=None,
        help="Optional threshold override (defaults to DEFAULT_THRESHOLD in .env).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    result = table_detection(
        args.image_path,
        {"task_id": args.task_id, "file_id": args.file_id},
        database_url=args.database_url,
        threshold=args.threshold,
    )
    print(json.dumps(result, indent=2))
