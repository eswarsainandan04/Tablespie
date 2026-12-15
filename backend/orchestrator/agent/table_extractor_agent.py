"""VLM agent wrapper to extract strict HTML tables from cropped table images."""

from __future__ import annotations

import argparse
import base64
from collections.abc import Iterator
import csv
import io
import logging
import os
from pathlib import Path
import re
import sys
import threading

# pyrefly: ignore[missing-import]
from dotenv import load_dotenv
# pyrefly: ignore[missing-import]
from PIL import Image, ImageOps
# pyrefly: ignore[missing-import]
import requests

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

INSTRUCTIONS_PATH = Path(__file__).resolve().parent / "prompt" / "instructions.txt"
ENV_PATH = PROJECT_ROOT / ".env"
TOKENS_CSV_PATH = PROJECT_ROOT / "orchestrator" / "tokens" / "llm_tokens.csv"
VLM_OUTPUT_LOG_PATH = PROJECT_ROOT / "orchestrator" / "tokens" / "vlm_output_logs.log"
TOKEN_CSV_FIELDS = ["task_id", "input_tokens", "output_tokens", "total_tokens"]

DEFAULT_TIMEOUT_SECONDS = 90
EMPTY_TABLE_HTML = "<table></table>"

_TABLE_BLOCK_RE = re.compile(r"<table\b[^>]*>.*?</table>", re.IGNORECASE | re.DOTALL)
_TOKENS_CSV_LOCK = threading.Lock()
_VLM_LOGGER_LOCK = threading.Lock()


def _get_vlm_logger(log_path: Path | str = VLM_OUTPUT_LOG_PATH) -> logging.Logger:
    """Return a thread-safe file logger writing raw VLM outputs to vlm_output_logs.log."""
    resolved = Path(log_path).resolve()
    logger_name = f"vlm_output_logger:{resolved}"
    logger = logging.getLogger(logger_name)
    if logger.handlers:
        return logger

    with _VLM_LOGGER_LOCK:
        if not logger.handlers:
            resolved.parent.mkdir(parents=True, exist_ok=True)
            handler = logging.FileHandler(resolved, encoding="utf-8")
            handler.setFormatter(
                logging.Formatter("%(asctime)s | %(message)s")
            )
            logger.setLevel(logging.INFO)
            logger.propagate = False
            logger.addHandler(handler)
    return logger


def log_vlm_output(
    raw_output: str,
    *,
    task_id: str | None = None,
    model: str = "",
    log_path: Path | str = VLM_OUTPUT_LOG_PATH,
) -> None:
    """Append a single VLM response entry to vlm_output_logs.log."""
    logger = _get_vlm_logger(log_path)
    logger.info(
        "task_id=%s | model=%s | raw_output=%r",
        task_id or "none",
        model or "unknown",
        raw_output,
    )


def load_instructions(prompt_path: Path | str = INSTRUCTIONS_PATH) -> str:
    """Load the system prompt from prompt/instructions.txt."""
    resolved = Path(prompt_path).resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"Instructions file not found: {resolved}")
    return resolved.read_text(encoding="utf-8").strip()


def get_images(payload: dict | list) -> Iterator[Image.Image]:
    """Yield cropped images one by one from image_cropper output."""
    if isinstance(payload, dict):
        images = payload.get("cropped_images") or []
    elif isinstance(payload, list):
        images = payload
    else:
        raise TypeError(
            f"Expected dict or list of images, got {type(payload).__name__}."
        )

    for img in images:
        yield img


def _image_to_data_url(image: Image.Image | str | Path) -> str:
    """Convert an in-memory PIL Image (or image path) into a PNG data URL."""
    if isinstance(image, (str, Path)):
        img_path = Path(image).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Image not found: {img_path}")
        with Image.open(img_path) as opened:
            rgb_image = ImageOps.exif_transpose(opened).convert("RGB")
    elif isinstance(image, Image.Image):
        rgb_image = ImageOps.exif_transpose(image).convert("RGB")
    else:
        raise TypeError(f"Expected PIL.Image.Image or path, got {type(image).__name__}.")

    buffer = io.BytesIO()
    rgb_image.save(buffer, format="PNG")
    b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")
    return f"data:image/png;base64,{b64}"


def _clean_html_output(raw_text: str) -> str:
    """Extract a clean <table>...</table> HTML block from VLM output."""
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:html|xml)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    match = _TABLE_BLOCK_RE.search(cleaned)
    if match:
        return match.group(0).strip()
    return EMPTY_TABLE_HTML


def _get_vlm_config() -> tuple[str, str, str]:
    """Load API_KEY, BASE_URL, and VLM_MODEL from .env / environment variables."""
    load_dotenv(ENV_PATH)
    api_key = os.getenv("API_KEY", "").strip()
    base_url = os.getenv("BASE_URL", "").strip()
    vlm_model = os.getenv("VLM_MODEL", "").strip()

    missing = [
        name
        for name, val in (
            ("API_KEY", api_key),
            ("BASE_URL", base_url),
            ("VLM_MODEL", vlm_model),
        )
        if not val
    ]
    if missing:
        raise ValueError(
            f"Missing required environment variable(s) in {ENV_PATH}: {', '.join(missing)}"
        )
    return api_key, base_url, vlm_model


def _extract_usage(data: dict) -> tuple[int, int, int]:
    """Extract (input_tokens, output_tokens, total_tokens) from VLM API response."""
    usage = data.get("usage") or {}
    raw_in = (
        usage.get("prompt_tokens")
        if usage.get("prompt_tokens") is not None
        else usage.get("input_tokens")
    )
    raw_out = (
        usage.get("completion_tokens")
        if usage.get("completion_tokens") is not None
        else usage.get("output_tokens")
    )
    input_tokens = int(raw_in or 0)
    output_tokens = int(raw_out or 0)
    raw_total = usage.get("total_tokens")
    total_tokens = (
        int(raw_total) if raw_total is not None else (input_tokens + output_tokens)
    )
    return input_tokens, output_tokens, total_tokens


def record_token_usage(
    task_id: str,
    input_tokens: int,
    output_tokens: int,
    total_tokens: int,
    csv_path: Path | str = TOKENS_CSV_PATH,
) -> dict:
    """Accumulate token usage for task_id in orchestrator/tokens/llm_tokens.csv."""
    resolved_csv = Path(csv_path).resolve()
    resolved_csv.parent.mkdir(parents=True, exist_ok=True)

    with _TOKENS_CSV_LOCK:
        rows: list[dict[str, str]] = []
        if resolved_csv.is_file() and resolved_csv.stat().st_size > 0:
            with resolved_csv.open("r", newline="", encoding="utf-8") as handle:
                rows = list(csv.DictReader(handle))

        updated_row: dict | None = None
        for row in rows:
            if row.get("task_id") == task_id:
                new_in = int(row.get("input_tokens") or 0) + int(input_tokens)
                new_out = int(row.get("output_tokens") or 0) + int(output_tokens)
                new_tot = int(row.get("total_tokens") or 0) + int(total_tokens)
                row["input_tokens"] = str(new_in)
                row["output_tokens"] = str(new_out)
                row["total_tokens"] = str(new_tot)
                updated_row = {
                    "task_id": task_id,
                    "input_tokens": new_in,
                    "output_tokens": new_out,
                    "total_tokens": new_tot,
                }
                break

        if updated_row is None:
            updated_row = {
                "task_id": task_id,
                "input_tokens": int(input_tokens),
                "output_tokens": int(output_tokens),
                "total_tokens": int(total_tokens),
            }
            rows.append({k: str(v) for k, v in updated_row.items()})

        with resolved_csv.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=TOKEN_CSV_FIELDS)
            writer.writeheader()
            writer.writerows(rows)

    return updated_row


def get_task_token_usage(
    task_id: str,
    csv_path: Path | str = TOKENS_CSV_PATH,
) -> dict:
    """Read accumulated token usage for task_id from llm_tokens.csv."""
    resolved_csv = Path(csv_path).resolve()
    if resolved_csv.is_file() and resolved_csv.stat().st_size > 0:
        with _TOKENS_CSV_LOCK:
            with resolved_csv.open("r", newline="", encoding="utf-8") as handle:
                for row in csv.DictReader(handle):
                    if row.get("task_id") == task_id:
                        return {
                            "task_id": task_id,
                            "input_tokens": int(row.get("input_tokens") or 0),
                            "output_tokens": int(row.get("output_tokens") or 0),
                            "total_tokens": int(row.get("total_tokens") or 0),
                        }
    return {
        "task_id": task_id,
        "input_tokens": 0,
        "output_tokens": 0,
        "total_tokens": 0,
    }


def table_extector_agent(
    image: Image.Image | str | Path,
    prompt_path: Path | str = INSTRUCTIONS_PATH,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    task_id: str | None = None,
    tokens_csv_path: Path | str = TOKENS_CSV_PATH,
) -> str:
    """Send a single cropped table image to the VLM and return strict <table> HTML."""
    api_key, base_url, vlm_model = _get_vlm_config()
    instructions = load_instructions(prompt_path)
    image_data_url = _image_to_data_url(image)

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    body = {
        "model": vlm_model,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": instructions},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "Extract the table from this image strictly following the HTML template.",
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": image_data_url},
                    },
                ],
            },
        ],
    }

    response = requests.post(base_url, headers=headers, json=body, timeout=timeout)
    response.raise_for_status()
    data = response.json()

    input_tokens, output_tokens, total_tokens = _extract_usage(data)
    if task_id:
        record_token_usage(
            str(task_id),
            input_tokens,
            output_tokens,
            total_tokens,
            csv_path=tokens_csv_path,
        )

    choices = data.get("choices") or []
    if not choices:
        log_vlm_output("<empty choices>", task_id=task_id, model=vlm_model)
        return EMPTY_TABLE_HTML

    content = choices[0].get("message", {}).get("content", "")
    if isinstance(content, list):
        content = "".join(
            part.get("text", "") for part in content if isinstance(part, dict)
        )
    raw_text = str(content)
    log_vlm_output(raw_text, task_id=task_id, model=vlm_model)
    return _clean_html_output(raw_text)


table_extractor_agent = table_extector_agent


def _format_vlm_exception(exc: Exception) -> str:
    """Format VLM/network exceptions cleanly while preserving details in CLI logs."""
    if isinstance(exc, requests.exceptions.HTTPError):
        status_code = exc.response.status_code if exc.response is not None else None
        if status_code == 402:
            return "VLM payment required or credits exhausted (HTTP 402)."
        if status_code == 429:
            return "VLM rate limit exceeded or server busy (HTTP 429)."
        if status_code in {401, 403}:
            return f"VLM authentication failed (HTTP {status_code})."
        if status_code in {500, 502, 503, 504}:
            return f"VLM server temporarily unavailable (HTTP {status_code})."
        return f"VLM HTTP error (HTTP {status_code})."
    if isinstance(exc, requests.exceptions.Timeout):
        return "VLM request timed out."
    if isinstance(exc, requests.exceptions.RequestException):
        return "VLM network connection error."
    return str(exc) or "VLM extraction failed."


def extract_tables_from_crops(
    crop_payload: dict,
    prompt_path: Path | str = INSTRUCTIONS_PATH,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    tokens_csv_path: Path | str = TOKENS_CSV_PATH,
) -> dict:
    """Iterate cropped_images one by one via get_images and extract HTML per table."""
    task_id = crop_payload.get("task_id")
    tables_bb_info = [
        [round(float(v), 2) for v in bbox]
        for bbox in (crop_payload.get("tables_bb_info") or [])
    ]
    tables_html: list[str] = []
    for img in get_images(crop_payload):
        try:
            html_out = table_extector_agent(
                img,
                prompt_path=prompt_path,
                timeout=timeout,
                task_id=task_id,
                tokens_csv_path=tokens_csv_path,
            )
            tables_html.append(html_out)
        except Exception as e:
            print(e)
            return {
                "task_id": task_id,
                "file_id": crop_payload.get("file_id"),
                "tables_html": tables_html,
                "tables_bb_info": tables_bb_info[: len(tables_html)],
                "extraction_failed": True,
                "error": _format_vlm_exception(e),
            }

    return {
        "task_id": task_id,
        "file_id": crop_payload.get("file_id"),
        "tables_html": tables_html,
        "tables_bb_info": tables_bb_info,
        "extraction_failed": False,
        "error": None,
    }


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for testing table_extector_agent on a single image."""
    parser = argparse.ArgumentParser(
        description="Run table_extector_agent on a single table image."
    )
    parser.add_argument("image_path", type=Path, help="Path to cropped table image.")
    parser.add_argument(
        "--prompt-path",
        type=Path,
        default=INSTRUCTIONS_PATH,
        help=f"Optional prompt path (default: {INSTRUCTIONS_PATH}).",
    )
    parser.add_argument(
        "--task-id",
        default="cli",
        help="Task ID recorded in orchestrator/tokens/llm_tokens.csv (default: cli).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    try:
        html_output = table_extector_agent(
            args.image_path,
            prompt_path=args.prompt_path,
            task_id=args.task_id,
        )
        print(html_output)
    except Exception as e:
        print(e)
