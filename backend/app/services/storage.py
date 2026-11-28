"""Uploaded-file storage on local disk: {UPLOAD_DIR}/{user_id}/{uuid}{ext}.

`documents.stored_path` holds the path relative to UPLOAD_DIR (`{user_id}/{uuid}{ext}`).
"""

import asyncio
import uuid
from pathlib import Path

from app.config import get_settings


def root() -> Path:
    return Path(get_settings().upload_dir).resolve()


def resolve(stored_path: str) -> Path:
    path = (root() / stored_path).resolve()
    if not path.is_relative_to(root()):
        raise ValueError("Path escapes upload directory")
    return path


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


async def save(user_id: uuid.UUID, ext: str, data: bytes) -> str:
    stored = f"{user_id}/{uuid.uuid4()}{ext}"
    await asyncio.to_thread(_write, resolve(stored), data)
    return stored


async def delete(stored_path: str) -> None:
    try:
        await asyncio.to_thread(resolve(stored_path).unlink, True)
    except (OSError, ValueError):
        pass
