import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.middleware import SlowAPIMiddleware

from app.api import auth, chat, conversations, documents, health, messages
from app.config import get_settings
from app.core.errors import register_error_handlers
from app.core.limiter import limiter
from app.core.logging import RequestIdMiddleware, setup_logging
from app.core.middleware import CatchAllMiddleware, UploadGuardMiddleware
from app.db import engine
from app.services import ingestion

logger = logging.getLogger("chatter.main")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    try:
        stale = await ingestion.cleanup_stale_processing()
        if stale:
            logger.warning("marked %d stale processing documents as failed", stale)
    except Exception as exc:  # DB may be down; the app should still start (health reports it)
        logger.warning("startup cleanup skipped: %s", type(exc).__name__)
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    setup_logging(settings.is_dev)
    app = FastAPI(title="Chatter API", version=settings.app_version, lifespan=lifespan)

    app.state.limiter = limiter
    register_error_handlers(app)

    # add_middleware: first added = innermost. CORS is outermost so every response gets headers.
    app.add_middleware(UploadGuardMiddleware)
    app.add_middleware(CatchAllMiddleware)
    app.add_middleware(SlowAPIMiddleware)
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    api = APIRouter(prefix="/api")
    api.include_router(health.router)
    api.include_router(auth.router)
    api.include_router(conversations.router)
    api.include_router(messages.router)
    api.include_router(chat.router)
    api.include_router(documents.router)
    app.include_router(api)
    return app


app = create_app()
