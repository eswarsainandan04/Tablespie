"""Version 1 utilization metrics endpoint under the JWT-protected router."""

from __future__ import annotations

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, Depends, Query
# pyrefly: ignore[missing-import]
from fastapi.concurrency import run_in_threadpool

from services.auth import get_current_user
from services.utilize_metrics import get_user_metrics

router = APIRouter(tags=["Metrics"])


@router.get("/metrics")
async def get_extraction_metrics(
    period: str = Query(
        default="weeks",
        description="Time range filter: 'weeks' (default, 7 days), 'months' (30 days), or 'years' (12 months).",
    ),
    tz_offset_minutes: int = Query(
        default=0,
        ge=-840,
        le=840,
        description="Client UTC offset in minutes from Date.getTimezoneOffset().",
    ),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Return user extraction KPIs and daily/monthly task counts for the requested period."""
    return await run_in_threadpool(
        get_user_metrics,
        current_user["user_id"],
        period,
        tz_offset_minutes,
    )
