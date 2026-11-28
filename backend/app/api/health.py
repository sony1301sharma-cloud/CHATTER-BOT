from fastapi import APIRouter
from sqlalchemy import text

from app.api.deps import SessionDep
from app.config import get_settings

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(session: SessionDep) -> dict[str, str]:
    s = get_settings()
    try:
        await session.execute(text("SELECT 1"))
        db = "ok"
    except Exception:
        db = "error"
    return {
        "status": "ok" if db == "ok" else "degraded",
        "db": db,
        "version": s.app_version,
        "model": s.gemini_chat_model,
    }
