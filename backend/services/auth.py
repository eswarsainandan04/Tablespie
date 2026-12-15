"""Authentication service managing user signup/login and JWT access/refresh tokens."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
import uuid

# pyrefly: ignore[missing-import]
import bcrypt
# pyrefly: ignore[missing-import]
from dotenv import load_dotenv
# pyrefly: ignore[missing-import]
from fastapi import Depends, HTTPException, status
# pyrefly: ignore[missing-import]
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
# pyrefly: ignore[missing-import]
import jwt

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from services.database import (
    create_user,
    get_user_by_email,
    get_user_by_id,
    verify_api_key_hash,
)
from services.key_management import hash_api_key

ENV_PATH = PROJECT_ROOT / ".env"
_BEARER_SCHEME = HTTPBearer(auto_error=False)
_API_KEY_SCHEME = APIKeyHeader(name="X-API-Key", auto_error=False)


def _get_jwt_config(env_path: Path | str = ENV_PATH) -> tuple[str, str, int, int]:
    """Load JWT secret, algorithm, and expiration settings from .env / environment."""
    resolved_env = Path(env_path).resolve()
    load_dotenv(resolved_env, override=False)

    secret_key = os.getenv("JWT_SECRET_KEY", "").strip()
    if not secret_key:
        raise ValueError(
            f"Missing required environment variable JWT_SECRET_KEY in {resolved_env}"
        )

    algorithm = os.getenv("JWT_ALGORITHM", "HS256").strip() or "HS256"
    access_minutes = max(1, int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30").strip() or 30))
    refresh_days = max(1, int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30").strip() or 30))
    return secret_key, algorithm, access_minutes, refresh_days


def _hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt with UTF-8 length validation."""
    password_bytes = password.encode("utf-8")
    if len(password_bytes) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters long.",
        )
    if len(password_bytes) > 72:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must not exceed 72 bytes.",
        )
    return bcrypt.hashpw(password_bytes, bcrypt.gensalt()).decode("utf-8")


def _verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        password_bytes = plain_password.encode("utf-8")
        if len(password_bytes) > 72:
            return False
        return bcrypt.checkpw(password_bytes, stored_hash.encode("utf-8"))
    except ValueError:
        return False


def _sanitize_user(user: dict) -> dict:
    """Return user fields safe for API responses without the password hash."""
    return {
        "user_id": user["user_id"],
        "name": user["name"],
        "email": user["email"],
        "created_at": user.get("created_at"),
        "updated_at": user.get("updated_at"),
    }


def generate_access_token(
    user_id: str,
    expires_delta: timedelta | None = None,
) -> str:
    """Generate a signed short-lived JWT access token containing user_id."""
    secret_key, algorithm, access_minutes, _ = _get_jwt_config()
    expire_at = datetime.now(timezone.utc) + (
        expires_delta if expires_delta is not None else timedelta(minutes=access_minutes)
    )
    payload = {
        "user_id": str(user_id),
        "exp": expire_at,
    }
    return jwt.encode(payload, secret_key, algorithm=algorithm)


def generate_refresh_token(
    user_id: str,
    expires_delta: timedelta | None = None,
) -> str:
    """Generate a signed long-lived JWT refresh token containing user_id."""
    secret_key, algorithm, _, refresh_days = _get_jwt_config()
    expire_at = datetime.now(timezone.utc) + (
        expires_delta if expires_delta is not None else timedelta(days=refresh_days)
    )
    payload = {
        "user_id": str(user_id),
        "exp": expire_at,
    }
    return jwt.encode(payload, secret_key, algorithm=algorithm)


def decode_jwt_token(token: str, expired_detail: str = "Token has expired.") -> str:
    """Decode and validate a JWT token and return its user_id claim."""
    secret_key, algorithm, _, _ = _get_jwt_config()
    try:
        payload = jwt.decode(token, secret_key, algorithms=[algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=expired_detail,
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user_id = payload.get("user_id")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload: missing user_id.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return str(user_id)


def _build_token_bundle(user: dict) -> dict:
    """Create access and refresh tokens for a user record."""
    _, _, access_minutes, _ = _get_jwt_config()
    user_id = user["user_id"]
    return {
        "access_token": generate_access_token(user_id),
        "refresh_token": generate_refresh_token(user_id),
        "token_type": "bearer",
        "expires_in": access_minutes * 60,
        "user": _sanitize_user(user),
    }


def user_sign(
    name: str,
    email: str,
    password: str,
    database_url: str | None = None,
) -> dict:
    """Register a new user in MySQL and issue access + refresh JWT tokens."""
    cleaned_name = name.strip()
    normalized_email = email.strip().lower()
    if not cleaned_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Name is required.",
        )
    if not normalized_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email is required.",
        )

    existing = get_user_by_email(normalized_email, database_url=database_url)
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    password_hash = _hash_password(password)
    user_id = str(uuid.uuid4())
    created_user = create_user(
        user_id=user_id,
        name=cleaned_name,
        email=normalized_email,
        password_hash=password_hash,
        database_url=database_url,
    )
    return _build_token_bundle(created_user)


def user_login(
    email: str,
    password: str,
    database_url: str | None = None,
) -> dict:
    """Authenticate an existing user and issue fresh access + refresh JWT tokens."""
    normalized_email = email.strip().lower()
    user = get_user_by_email(normalized_email, database_url=database_url)
    if user is None or not _verify_password(password, user["password"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _build_token_bundle(user)


def get_user_profile_by_refresh_token(
    refresh_token: str,
    database_url: str | None = None,
) -> dict:
    """Decode user_id from refresh_token and fetch the user profile via get_user_by_id."""
    user_id = decode_jwt_token(
        refresh_token,
        expired_detail="Refresh token has expired. Please log in again.",
    )
    user = get_user_by_id(user_id, database_url=database_url)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found for refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _sanitize_user(user)


def regenerate_access_token(
    refresh_token: str,
    database_url: str | None = None,
) -> dict:
    """Validate a refresh token, fetch user via get_user_by_id, and issue a fresh access token."""
    user = get_user_profile_by_refresh_token(refresh_token, database_url=database_url)
    _, _, access_minutes, _ = _get_jwt_config()
    return {
        "access_token": generate_access_token(user["user_id"]),
        "token_type": "bearer",
        "expires_in": access_minutes * 60,
        "user": user,
    }


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_BEARER_SCHEME),
) -> dict:
    """FastAPI dependency validating the Bearer access token for protected routes."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id = decode_jwt_token(
        credentials.credentials,
        expired_detail="Access token expired.",
    )
    user = get_user_by_id(user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _sanitize_user(user)


def verify_api_key(
    raw_key: str,
    database_url: str | None = None,
) -> str | None:
    """Verify a raw API key via database.py and return user_id if valid."""
    cleaned = raw_key.strip()
    if not cleaned:
        return None
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    return verify_api_key_hash(
        hash_api_key(cleaned),
        now_utc=now_utc,
        database_url=database_url,
    )


def get_current_user_or_api_key(
    credentials: HTTPAuthorizationCredentials | None = Depends(_BEARER_SCHEME),
    api_key: str | None = Depends(_API_KEY_SCHEME),
) -> dict:
    """FastAPI dependency accepting either a Bearer JWT token or an X-API-Key / Bearer sk_ key."""
    raw_api_key = (api_key or "").strip()
    if not raw_api_key and credentials and credentials.credentials.strip().startswith("sk_"):
        raw_api_key = credentials.credentials.strip()

    api_key_hash: str | None = None
    if raw_api_key:
        user_id = verify_api_key(raw_api_key)
        if user_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired API key.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        api_key_hash = hash_api_key(raw_api_key)
    elif credentials and credentials.credentials:
        user_id = decode_jwt_token(
            credentials.credentials,
            expired_detail="Access token expired.",
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = get_user_by_id(user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    sanitized = _sanitize_user(user)
    if api_key_hash is not None:
        sanitized["api_key_hash"] = api_key_hash
    return sanitized
