"""Version 1 authentication endpoints for signup, login, and access-token refresh."""

from __future__ import annotations

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, Body, Header, HTTPException, status
# pyrefly: ignore[missing-import]
from fastapi.concurrency import run_in_threadpool
# pyrefly: ignore[missing-import]
from pydantic import BaseModel, EmailStr, Field

from services.auth import (
    get_user_profile_by_refresh_token,
    regenerate_access_token,
    user_login,
    user_sign,
)

router = APIRouter(tags=["Auth"])


class SignupRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=72)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=72)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=1)


@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest) -> dict:
    """Create a new user account and return JWT access + refresh tokens."""
    return await run_in_threadpool(
        user_sign,
        payload.name,
        str(payload.email),
        payload.password,
    )


@router.post("/login")
async def login(payload: LoginRequest) -> dict:
    """Authenticate an existing user and return JWT access + refresh tokens."""
    return await run_in_threadpool(
        user_login,
        str(payload.email),
        payload.password,
    )


@router.post("/refresh")
async def refresh_access_token(
    payload: RefreshTokenRequest | None = Body(default=None),
    authorization: str | None = Header(default=None),
) -> dict:
    """Regenerate a fresh access token using a valid refresh token."""
    token = payload.refresh_token.strip() if payload else ""
    if not token and authorization:
        scheme, _, creds = authorization.partition(" ")
        if scheme.lower() == "bearer":
            token = creds.strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="refresh_token is required.",
        )

    return await run_in_threadpool(regenerate_access_token, token)


@router.post("/profile")
async def get_profile_from_refresh_token(
    payload: RefreshTokenRequest | None = Body(default=None),
    authorization: str | None = Header(default=None),
) -> dict:
    """Extract user_id from refresh_token and return the user profile via get_user_by_id."""
    token = payload.refresh_token.strip() if payload else ""
    if not token and authorization:
        scheme, _, creds = authorization.partition(" ")
        if scheme.lower() == "bearer":
            token = creds.strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="refresh_token is required.",
        )

    user = await run_in_threadpool(get_user_profile_by_refresh_token, token)
    return {"user": user}
