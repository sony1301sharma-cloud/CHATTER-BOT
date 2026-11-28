"""Document CRUD, upload validation and ownership checks."""

import uuid
from pathlib import PurePath

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotFoundError
from app.models import Chunk, Document, DocumentStatus
from app.services import conversations as conv_svc
from app.services import storage

ALLOWED: dict[str, tuple[str, set[str]]] = {
    ".pdf": ("application/pdf", {"application/pdf"}),
    ".docx": (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ),
    ".txt": ("text/plain", {"text/plain"}),
    ".md": ("text/markdown", {"text/markdown", "text/x-markdown", "text/plain"}),
}
GENERIC_MIME = {"", "application/octet-stream"}


def validate_upload(filename: str, content_type: str | None, data: bytes) -> tuple[str, str]:
    """Return (ext, canonical_mime) or raise AppError. Never trusts the filename alone."""
    ext = PurePath(filename or "").suffix.lower()
    if ext not in ALLOWED:
        raise AppError(415, "unsupported_file_type", "Only PDF, DOCX, TXT and MD files are allowed")
    if not data:
        raise AppError(400, "empty_file", "The uploaded file is empty")
    mime, accepted = ALLOWED[ext]
    declared = (content_type or "").split(";")[0].strip().lower()
    if declared not in GENERIC_MIME and declared not in accepted:
        raise AppError(415, "unsupported_file_type", "File type does not match its extension")
    if ext == ".pdf" and not data.startswith(b"%PDF"):
        raise AppError(415, "invalid_file", "File content is not a valid PDF")
    if ext == ".docx" and not data.startswith(b"PK\x03\x04"):
        raise AppError(415, "invalid_file", "File content is not a valid DOCX")
    if ext in {".txt", ".md"}:
        if b"\x00" in data[:8192]:
            raise AppError(415, "invalid_file", "File content is not valid text")
        try:
            data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise AppError(415, "invalid_file", "Text files must be UTF-8 encoded") from exc
    return ext, mime


async def create_document(
    session: AsyncSession,
    user_id: uuid.UUID,
    filename: str,
    content_type: str | None,
    data: bytes,
    conversation_id: uuid.UUID | None,
) -> Document:
    ext, mime = validate_upload(filename, content_type, data)
    if conversation_id is not None:  # fail early (404) before writing anything
        await conv_svc.get_owned(session, user_id, conversation_id)
    stored = await storage.save(user_id, ext, data)
    doc = Document(
        user_id=user_id,
        filename=PurePath(filename).name[:500] or f"upload{ext}",
        stored_path=stored,
        mime_type=mime,
        size_bytes=len(data),
        status=DocumentStatus.processing,
    )
    session.add(doc)
    await session.flush()
    if conversation_id is not None:
        await conv_svc.attach_document(session, user_id, conversation_id, doc.id)
    await session.refresh(doc)
    return doc


async def get_owned(session: AsyncSession, user_id: uuid.UUID, document_id: uuid.UUID) -> Document:
    doc = await session.scalar(
        select(Document).where(Document.id == document_id, Document.user_id == user_id)
    )
    if doc is None:
        raise NotFoundError("Document not found")
    return doc


async def list_documents(session: AsyncSession, user_id: uuid.UUID) -> list[Document]:
    rows = await session.scalars(
        select(Document).where(Document.user_id == user_id).order_by(Document.created_at.desc())
    )
    return list(rows.all())


async def get_chunk(
    session: AsyncSession, user_id: uuid.UUID, document_id: uuid.UUID, chunk_id: uuid.UUID
) -> Chunk:
    doc = await get_owned(session, user_id, document_id)
    chunk = await session.scalar(
        select(Chunk).where(
            Chunk.id == chunk_id, Chunk.document_id == doc.id, Chunk.user_id == user_id
        )
    )
    if chunk is None:
        raise NotFoundError("Chunk not found")
    return chunk


async def delete_document(session: AsyncSession, user_id: uuid.UUID, document_id: uuid.UUID) -> str:
    """Delete the row (chunks + links cascade) and return its stored path.

    The caller commits, then removes the file, so a failed commit never loses the file.
    """
    doc = await get_owned(session, user_id, document_id)
    stored = doc.stored_path
    await session.delete(doc)
    await session.flush()
    return stored
