"""Service layer for API key generation, hashing, expiration handling, and CRUD."""

from __future__ import annotations

from datetime import date, datetime, timezone
import hashlib
from pathlib import Path
import re
import secrets
import string
import sys
import uuid

# pyrefly: ignore[missing-import]
from fastapi import HTTPException, status

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import (
    delete_api_key_record,
    get_api_key_by_id,
    insert_api_key,
    list_api_keys_by_user,
    touch_api_key_last_used,
    touch_api_key_last_used_by_hash,
    update_api_key_record,
)

KEY_PREFIX_ALPHABET = string.ascii_letters + string.digits
KEY_PREFIX_RANDOM_LENGTH = 6
_DATE_ONLY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NO_EXPIRATION_VALUES = {"", "never", "no_expiration", "no expiration", "none", "null"}
_MAX_MYSQL_TIMESTAMP_UTC = datetime(2038, 1, 19, 3, 14, 7)
_UNSET = object()


def _utc_now_naive() -> datetime:
    """Return current UTC timestamp without tzinfo to match MySQL TIMESTAMP."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _generate_key_prefix() -> str:
    """Generate a key_prefix formatted as sk_XXXXXX (6 random alphanumeric chars)."""
    suffix = "".join(
        secrets.choice(KEY_PREFIX_ALPHABET) for _ in range(KEY_PREFIX_RANDOM_LENGTH)
    )
    return f"sk_{suffix}"


def hash_api_key(raw_key: str) -> str:
    """Compute the hex SHA-256 hash of a raw API key."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def _parse_stored_timestamp(raw_ts: str | None) -> datetime | None:
    """Parse a stored MySQL TIMESTAMP string into a naive UTC datetime."""
    if not raw_ts:
        return None
    cleaned = raw_ts.strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _parse_expires_at(
    raw_expires_at: str | date | datetime | None,
    *,
    no_expiration: bool = False,
) -> datetime | None:
    """Normalize calendar date / ISO datetime / No Expiration into naive UTC datetime or None."""
    if no_expiration or raw_expires_at is None:
        return None

    now_utc = _utc_now_naive()

    if isinstance(raw_expires_at, datetime):
        parsed = (
            raw_expires_at.astimezone(timezone.utc).replace(tzinfo=None)
            if raw_expires_at.tzinfo is not None
            else raw_expires_at
        )
    elif isinstance(raw_expires_at, date):
        parsed = datetime(
            raw_expires_at.year,
            raw_expires_at.month,
            raw_expires_at.day,
            23,
            59,
            59,
        )
    elif isinstance(raw_expires_at, str):
        cleaned = raw_expires_at.strip()
        if cleaned.lower() in _NO_EXPIRATION_VALUES:
            return None

        if _DATE_ONLY_RE.match(cleaned):
            try:
                cal_date = date.fromisoformat(cleaned)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid calendar date for expires_at. Expected YYYY-MM-DD.",
                ) from exc
            parsed = datetime(cal_date.year, cal_date.month, cal_date.day, 23, 59, 59)
        else:
            try:
                iso_dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid expires_at format. Use YYYY-MM-DD, ISO-8601 datetime, or null for No Expiration.",
                ) from exc
            parsed = (
                iso_dt.astimezone(timezone.utc).replace(tzinfo=None)
                if iso_dt.tzinfo is not None
                else iso_dt
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported expires_at type.",
        )

    if parsed <= now_utc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expiration date must be in the future.",
        )

    if parsed > _MAX_MYSQL_TIMESTAMP_UTC:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expiration date cannot exceed 2038-01-18; choose No Expiration for longer lifetimes.",
        )

    return parsed


def _clean_key_name(name: str) -> str:
    """Validate and normalize an API key label."""
    cleaned = name.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="API key name is required.",
        )
    if len(cleaned) > 120:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="API key name must not exceed 120 characters.",
        )
    return cleaned


def handle_expiration(record: dict) -> dict:
    """Return a copy of an API key record with is_active=False if expires_at has passed."""
    exp_dt = _parse_stored_timestamp(record.get("expires_at"))
    if exp_dt is not None and exp_dt <= _utc_now_naive() and record.get("is_active"):
        return {**record, "is_active": False}
    return record


def create_api_key(
    user_id: str,
    name: str,
    expires_at: str | date | datetime | None = None,
    no_expiration: bool = False,
    database_url: str | None = None,
) -> dict:
    """Generate a new API key (sk_XXXXXX + secret), store its SHA-256 hash, and return the raw key once."""
    cleaned_user_id = user_id.strip()
    if not cleaned_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="user_id is required.",
        )

    cleaned_name = _clean_key_name(name)
    parsed_expires_at = _parse_expires_at(expires_at, no_expiration=no_expiration)

    key_id = str(uuid.uuid4())
    key_prefix = _generate_key_prefix()
    raw_api_key = f"{key_prefix}_{secrets.token_urlsafe(32)}"
    key_hash = hash_api_key(raw_api_key)

    created = insert_api_key(
        key_id=key_id,
        user_id=cleaned_user_id,
        name=cleaned_name,
        key_prefix=key_prefix,
        key_hash=key_hash,
        is_active=True,
        expires_at=parsed_expires_at,
        database_url=database_url,
    )
    return {
        **created,
        "api_key": raw_api_key,
    }


def list_api_keys(
    user_id: str,
    database_url: str | None = None,
) -> list[dict]:
    """Return all API keys for user_id with effective expiration status applied."""
    rows = list_api_keys_by_user(user_id, database_url=database_url)
    return [handle_expiration(row) for row in rows]


def update_api_key(
    user_id: str,
    key_id: str,
    *,
    name: str | None = None,
    expires_at: str | date | datetime | None | object = _UNSET,
    no_expiration: bool = False,
    is_active: bool | None = None,
    database_url: str | None = None,
) -> dict:
    """Update an API key's name, expiration date, or active flag."""
    cleaned_key_id = key_id.strip()
    if not cleaned_key_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="key_id is required.",
        )

    raw_existing = get_api_key_by_id(cleaned_key_id, user_id, database_url=database_url)
    if raw_existing is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found.",
        )
    existing = handle_expiration(raw_existing)

    update_kwargs: dict = {}

    if name is not None:
        update_kwargs["name"] = _clean_key_name(name)

    expiration_requested = no_expiration or (expires_at is not _UNSET)
    if expiration_requested:
        raw_exp = None if no_expiration else expires_at
        parsed_expires_at = _parse_expires_at(
            raw_exp,  # type: ignore[arg-type]
            no_expiration=no_expiration,
        )
        update_kwargs["expires_at"] = parsed_expires_at
        # Reactivate an expired key when the user extends its expiration or sets No Expiration,
        # unless they explicitly requested is_active=False.
        if is_active is None and not existing["is_active"]:
            update_kwargs["is_active"] = True

    if is_active is not None:
        if is_active and not expiration_requested:
            existing_exp = _parse_stored_timestamp(existing.get("expires_at"))
            if existing_exp is not None and existing_exp <= _utc_now_naive():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot activate an expired API key. Provide a future expires_at or set no_expiration=true.",
                )
        update_kwargs["is_active"] = is_active

    if not update_kwargs:
        return existing

    updated = update_api_key_record(
        cleaned_key_id,
        user_id,
        database_url=database_url,
        **update_kwargs,
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found.",
        )
    return updated


def delete_api_key(
    user_id: str,
    key_id: str,
    database_url: str | None = None,
) -> dict:
    """Delete an API key owned by user_id."""
    cleaned_key_id = key_id.strip()
    if not cleaned_key_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="key_id is required.",
        )

    deleted = delete_api_key_record(
        cleaned_key_id,
        user_id,
        database_url=database_url,
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found.",
        )
    return {"status": "deleted", "key_id": cleaned_key_id}


def update_last_used(
    api_key: str | None = None,
    *,
    key_hash: str | None = None,
    key_id: str | None = None,
    database_url: str | None = None,
) -> None:
    """Update last_used_at timestamp for an API key after extraction completes."""
    if key_hash and key_hash.strip():
        touch_api_key_last_used_by_hash(key_hash.strip(), database_url=database_url)
        return
    if api_key and api_key.strip():
        touch_api_key_last_used_by_hash(
            hash_api_key(api_key.strip()),
            database_url=database_url,
        )
        return
    if key_id and key_id.strip():
        touch_api_key_last_used(key_id.strip(), database_url=database_url)
