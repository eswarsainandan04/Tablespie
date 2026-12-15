"""Version 1 API key management endpoints under the JWT-protected router."""

from __future__ import annotations

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
# pyrefly: ignore[missing-import]
from fastapi.concurrency import run_in_threadpool
# pyrefly: ignore[missing-import]
from pydantic import BaseModel, Field

from services.auth import get_current_user
from services.key_management import (
    _UNSET,
    create_api_key,
    delete_api_key,
    list_api_keys,
    update_api_key,
)

router = APIRouter(tags=["API Keys"])


class CreateKeyRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    expires_at: str | None = Field(
        default=None,
        description="Calendar date (YYYY-MM-DD), ISO-8601 datetime, or null for No Expiration.",
    )
    no_expiration: bool = Field(
        default=False,
        description="Set true when the user selects No Expiration.",
    )


class UpdateKeyRequest(BaseModel):
    key_id: str = Field(..., min_length=1, max_length=36)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    expires_at: str | None = Field(
        default=None,
        description="New calendar date (YYYY-MM-DD), ISO-8601 datetime, or null for No Expiration.",
    )
    no_expiration: bool = Field(
        default=False,
        description="Set true to remove expiration (No Expiration).",
    )
    is_active: bool | None = Field(default=None)


class DeleteKeyRequest(BaseModel):
    key_id: str = Field(..., min_length=1, max_length=36)


@router.get("/keys")
async def get_user_keys(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """List all API keys belonging to the authenticated user after syncing expiration."""
    keys = await run_in_threadpool(list_api_keys, current_user["user_id"])
    return {"keys": keys}


@router.post("/create_key", status_code=status.HTTP_201_CREATED)
async def create_user_key(
    payload: CreateKeyRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Create a new API key (sk_XXXXXX + SHA-256 hash) bound to the authenticated user."""
    return await run_in_threadpool(
        create_api_key,
        current_user["user_id"],
        payload.name,
        payload.expires_at,
        payload.no_expiration,
    )


@router.patch("/update_key")
async def update_user_key(
    payload: UpdateKeyRequest,
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Update an API key's name, expiration, or active status."""
    expires_arg = (
        payload.expires_at
        if "expires_at" in payload.model_fields_set
        else _UNSET
    )
    return await run_in_threadpool(
        update_api_key,
        current_user["user_id"],
        payload.key_id,
        name=payload.name,
        expires_at=expires_arg,
        no_expiration=payload.no_expiration,
        is_active=payload.is_active,
    )


@router.delete("/delete_key")
async def delete_user_key(
    key_id: str | None = Query(default=None, min_length=1, max_length=36),
    payload: DeleteKeyRequest | None = Body(default=None),
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Delete an API key via query parameter or JSON body for the authenticated user."""
    resolved_key_id = (key_id or (payload.key_id if payload else "")).strip()
    if not resolved_key_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="key_id is required.",
        )
    return await run_in_threadpool(
        delete_api_key,
        current_user["user_id"],
        resolved_key_id,
    )
