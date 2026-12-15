"""Service layer aggregating extraction KPIs and time-series task counts."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import sys

# pyrefly: ignore[missing-import]
from fastapi import HTTPException, status

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import get_user_metrics_rows

_PERIOD_ALIASES = {
    "week": "weeks",
    "weeks": "weeks",
    "month": "months",
    "months": "months",
    "year": "years",
    "years": "years",
}


def normalize_period(raw_period: str) -> str:
    """Validate and normalize the filter period to 'weeks', 'months', or 'years'."""
    normalized = _PERIOD_ALIASES.get((raw_period or "").strip().lower())
    if not normalized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid period filter. Expected 'weeks', 'months', or 'years'.",
        )
    return normalized


def _subtract_months(year: int, month: int, delta_months: int) -> tuple[int, int]:
    """Return (year, month) shifted backward by delta_months."""
    total = (year * 12 + (month - 1)) - delta_months
    return total // 12, (total % 12) + 1


def _compute_window(
    period: str,
    tz_offset_minutes: int,
    now_utc: datetime | None = None,
) -> tuple[datetime, list[tuple[str, str]]]:
    """Compute naive UTC start boundary and ordered (bucket_key, display_label) list."""
    utc_now = now_utc or datetime.now(timezone.utc).replace(tzinfo=None)
    local_now = utc_now - timedelta(minutes=tz_offset_minutes)
    local_today = local_now.date()

    if period == "weeks":
        start_date = local_today - timedelta(days=6)
        buckets = [
            (
                (d := start_date + timedelta(days=offset)).isoformat(),
                d.strftime("%d %b"),
            )
            for offset in range(7)
        ]
        since_local = datetime(start_date.year, start_date.month, start_date.day)
    elif period == "months":
        start_date = local_today - timedelta(days=29)
        buckets = [
            (
                (d := start_date + timedelta(days=offset)).isoformat(),
                d.strftime("%d %b"),
            )
            for offset in range(30)
        ]
        since_local = datetime(start_date.year, start_date.month, start_date.day)
    else:
        start_year, start_month = _subtract_months(
            local_today.year,
            local_today.month,
            11,
        )
        buckets = []
        for offset in range(12):
            m_total = (start_year * 12 + (start_month - 1)) + offset
            y = m_total // 12
            m = (m_total % 12) + 1
            d = date(y, m, 1)
            buckets.append((d.strftime("%Y-%m"), d.strftime("%b %Y")))
        since_local = datetime(start_year, start_month, 1)

    since_utc = since_local + timedelta(minutes=tz_offset_minutes)
    return since_utc, buckets


def _parse_created_at(raw_dt: object) -> datetime | None:
    """Normalize a MySQL TIMESTAMP / ISO string into a naive UTC datetime."""
    if isinstance(raw_dt, datetime):
        return (
            raw_dt.astimezone(timezone.utc).replace(tzinfo=None)
            if raw_dt.tzinfo is not None
            else raw_dt
        )
    if isinstance(raw_dt, str) and raw_dt.strip():
        dt = datetime.fromisoformat(raw_dt.strip().replace("Z", "+00:00"))
        return (
            dt.astimezone(timezone.utc).replace(tzinfo=None)
            if dt.tzinfo is not None
            else dt
        )
    return None


def _count_extracted_tables(raw_result: object) -> int:
    """Count total extracted tables stored in tasks.result JSON."""
    if not raw_result:
        return 0
    try:
        parsed = json.loads(raw_result) if isinstance(raw_result, str) else raw_result
    except (TypeError, ValueError):
        return 0

    if isinstance(parsed, list):
        return sum(
            len(item.get("pages", []))
            for item in parsed
            if isinstance(item, dict) and isinstance(item.get("pages"), list)
        )
    if isinstance(parsed, dict):
        return sum(
            len(page.get("tables", []))
            for pages in parsed.values()
            if isinstance(pages, list)
            for page in pages
            if isinstance(page, dict)
        )
    return 0


def get_user_metrics(
    user_id: str,
    period: str = "weeks",
    tz_offset_minutes: int = 0,
    database_url: str | None = None,
) -> dict:
    """Fetch extraction KPIs and line-chart task counts for user_id filtered by period."""
    normalized_period = normalize_period(period)
    since_utc, buckets = _compute_window(normalized_period, tz_offset_minutes)

    rows = get_user_metrics_rows(
        user_id=user_id,
        since_utc=since_utc,
        database_url=database_url,
    )

    counts_by_bucket: dict[str, int] = {key: 0 for key, _ in buckets}
    total_tasks = len(rows)
    successful_tasks = 0
    tables_extracted = 0
    pages_processed = 0
    files_processed = 0
    latencies: list[float] = []

    for row in rows:
        total_files = int(row.get("total_files") or 0)
        total_pages = int(row.get("total_pages") or 0)
        completed_pages = int(row.get("completed_pages") or 0)

        files_processed += total_files
        pages_processed += completed_pages
        tables_extracted += _count_extracted_tables(row.get("result"))

        if total_pages > 0 and completed_pages >= total_pages:
            successful_tasks += 1

        time_taken = row.get("time_taken")
        if time_taken is not None:
            latencies.append(float(time_taken))

        created_utc = _parse_created_at(row.get("created_at"))
        if created_utc is not None:
            local_dt = created_utc - timedelta(minutes=tz_offset_minutes)
            bucket_key = (
                local_dt.strftime("%Y-%m")
                if normalized_period == "years"
                else local_dt.date().isoformat()
            )
            if bucket_key in counts_by_bucket:
                counts_by_bucket[bucket_key] += 1

    success_rate = (
        round((successful_tasks / total_tasks) * 100.0, 1)
        if total_tasks > 0
        else 0.0
    )
    avg_latency = (
        round(sum(latencies) / len(latencies), 2)
        if latencies
        else 0.0
    )

    chart = [
        {
            "date": key,
            "label": label,
            "count": counts_by_bucket[key],
        }
        for key, label in buckets
    ]

    return {
        "period": normalized_period,
        "kpis": {
            "total_tasks": total_tasks,
            "tables_extracted": tables_extracted,
            "pages_processed": pages_processed,
            "files_processed": files_processed,
            "success_rate": success_rate,
            "avg_processing_latency": avg_latency,
        },
        "chart": chart,
    }
