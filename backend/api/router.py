"""Root API router wiring public auth routes and JWT-protected v1 endpoint routers."""

# pyrefly: ignore[missing-import]
from fastapi import APIRouter, Depends

from api.endpoints.v1.api_keys import router as api_keys_router
from api.endpoints.v1.extraction import router as extraction_router
from api.endpoints.v1.login import router as auth_router
from api.endpoints.v1.metrics import router as metrics_router
from api.endpoints.v1.progress import router as progress_router
from services.auth import get_current_user, get_current_user_or_api_key

api_router = APIRouter(prefix="/api")

# Public auth endpoints (/api/v1/signup, /api/v1/login, /api/v1/refresh)
api_router.include_router(auth_router, prefix="/v1")

# JWT-protected endpoints (API key management requires a logged-in user session)
protected_router = APIRouter(
    prefix="/v1",
    dependencies=[Depends(get_current_user)],
)
protected_router.include_router(api_keys_router)
protected_router.include_router(metrics_router)

# Extraction & progress endpoints accepting either a Bearer JWT or an API key
api_protected_router = APIRouter(
    prefix="/v1",
    dependencies=[Depends(get_current_user_or_api_key)],
)
api_protected_router.include_router(extraction_router)
api_protected_router.include_router(progress_router)

api_router.include_router(protected_router)
api_router.include_router(api_protected_router)
