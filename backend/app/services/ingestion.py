"""Document ingestion: parse, clean, split, embed, store. Never leaves a doc `processing`."""

import asyncio
import base64
import logging
import re
import uuid
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from langchain_core.messages import HumanMessage
from langchain_text_splitters import RecursiveCharacterTextSplitter
from sqlalchemy import update

from app.config import get_settings
from app.db import SessionFactory
from app.models import Chunk, Document, DocumentStatus
from app.services import llm, storage

logger = logging.getLogger("chatter.ingestion")

BATCH = 64
MAX_TRIES = 5
OCR_MIN_CHARS = 20
INGEST_TIMEOUT = 480  # seconds; patched in tests
STALE_AFTER = timedelta(minutes=10)
Page = tuple[int | None, str]


class IngestionError(Exception):
    """Failure with a message safe to show the user."""


async def _sleep(seconds: float) -> None:  # patched in tests
    await asyncio.sleep(seconds)


# ---------------------------------------------------------------- parsing


def _parse_pdf_sync(path: Path) -> tuple[list[Page], list[int]]:
    """Extract text per page; also return the page numbers that need OCR (no images held)."""
    import pymupdf  # lazy: native DLL may be blocked on some hosts

    pages: list[Page] = []
    scanned: list[int] = []
    with pymupdf.open(path) as pdf:
        for i, page in enumerate(pdf, start=1):
            text = page.get_text("text") or ""
            if len(text.strip()) < OCR_MIN_CHARS:
                scanned.append(i)
            pages.append((i, text))
    return pages, scanned


def _render_page_sync(path: Path, page_no: int) -> bytes:
    import pymupdf

    with pymupdf.open(path) as pdf:
        return pdf[page_no - 1].get_pixmap(dpi=150).tobytes("png")


async def _ocr_page(png: bytes) -> str:
    b64 = base64.b64encode(png).decode()
    msg = HumanMessage(
        content=[
            {"type": "text", "text": "Transcribe all text on this page exactly"},
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
        ]
    )
    name = get_settings().gemini_chat_model
    resp = await llm.build_chat_model(name).ainvoke([msg])
    return llm.chunk_text(resp).strip()


async def parse_pdf(path: Path) -> list[Page]:
    pages, scanned = await asyncio.to_thread(_parse_pdf_sync, path)
    if scanned:
        by_no = dict(pages)
        for no in scanned:  # one page at a time: render, OCR, drop the PNG
            try:
                png = await asyncio.to_thread(_render_page_sync, path, no)
                by_no[no] = await _ocr_page(png)
            except Exception as exc:  # a failed OCR page just stays (near-)empty
                logger.warning("ocr_failed page=%s error=%s", no, type(exc).__name__)
        pages = [(no, by_no[no]) for no, _ in pages]
    return pages


def _parse_docx_sync(path: Path) -> list[Page]:
    import docx  # lazy: lxml may be blocked on some hosts

    d = docx.Document(str(path))
    parts = [p.text for p in d.paragraphs if p.text.strip()]
    for table in d.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return [(None, "\n\n".join(parts))]


def _parse_text_sync(path: Path) -> list[Page]:
    return [(None, path.read_text(encoding="utf-8", errors="replace"))]


async def parse(path: Path, ext: str) -> list[Page]:
    if ext == ".pdf":
        return await parse_pdf(path)
    if ext == ".docx":
        return await asyncio.to_thread(_parse_docx_sync, path)
    return await asyncio.to_thread(_parse_text_sync, path)


# ---------------------------------------------------------------- cleaning


def _norm_line(line: str) -> str:
    return re.sub(r"\d+", "#", line.strip().lower())


def clean_pages(pages: list[Page], *, strip_repeats: bool) -> list[Page]:
    """Normalise whitespace, join hyphenated breaks, drop headers/footers (>60% of pages)."""
    texts = [re.sub(r"(\w)-\n(\w)", r"\1\2", t.replace("\r\n", "\n")) for _, t in pages]
    drop: set[str] = set()
    if strip_repeats and len(pages) >= 3:
        seen: Counter[str] = Counter()
        for t in texts:
            seen.update({_norm_line(ln) for ln in t.split("\n") if ln.strip()})
        drop = {ln for ln, c in seen.items() if c / len(pages) > 0.6}
    out: list[Page] = []
    for (no, _), t in zip(pages, texts, strict=True):
        lines = [
            re.sub(r"[ \t\f\v]+", " ", ln).strip()
            for ln in t.split("\n")
            if _norm_line(ln) not in drop or not ln.strip()
        ]
        cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
        out.append((no, cleaned))
    return out


def split_pages(pages: list[Page]) -> list[tuple[int | None, str]]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000, chunk_overlap=150, separators=["\n\n", "\n", ". ", " "]
    )
    return [(no, piece) for no, text in pages if text for piece in splitter.split_text(text)]


# ---------------------------------------------------------------- embedding


def _is_rate_limit(exc: Exception) -> bool:
    s = f"{type(exc).__name__} {exc}"
    return "429" in s or "RESOURCE_EXHAUSTED" in s or "ResourceExhausted" in s


async def embed_texts(texts: list[str]) -> list[list[float]]:
    embeddings = llm.get_embeddings()
    vectors: list[list[float]] = []
    for i in range(0, len(texts), BATCH):
        batch = texts[i : i + BATCH]
        for attempt in range(MAX_TRIES):
            try:
                vectors.extend(
                    await embeddings.aembed_documents(batch, task_type="retrieval_document")
                )
                break
            except Exception as exc:
                if not _is_rate_limit(exc) or attempt == MAX_TRIES - 1:
                    raise
                await _sleep(2**attempt)
    return vectors


# ---------------------------------------------------------------- orchestration


async def _set_status(document_id: uuid.UUID, **values: Any) -> None:
    async with SessionFactory() as session:
        await session.execute(update(Document).where(Document.id == document_id).values(**values))
        await session.commit()


async def _ingest(document_id: uuid.UUID) -> None:
    async with SessionFactory() as session:
        doc = await session.get(Document, document_id)
        if doc is None:
            return
        user_id, stored, ext = doc.user_id, doc.stored_path, Path(doc.stored_path).suffix.lower()

    pages = await parse(storage.resolve(stored), ext)
    pages = clean_pages(pages, strip_repeats=ext == ".pdf")
    pieces = split_pages(pages)
    if not pieces:
        raise IngestionError("No extractable text found in this document")
    vectors = await embed_texts([p for _, p in pieces])

    async with SessionFactory() as session:
        session.add_all(
            Chunk(
                document_id=document_id,
                user_id=user_id,
                chunk_index=i,
                page=no,
                content=text,
                embedding=vec,
                metadata_={},
            )
            for i, ((no, text), vec) in enumerate(zip(pieces, vectors, strict=True))
        )
        await session.execute(
            update(Document)
            .where(Document.id == document_id)
            .values(
                status=DocumentStatus.ready,
                page_count=len(pages) if ext == ".pdf" else None,
                error=None,
            )
        )
        await session.commit()


async def process_document(document_id: uuid.UUID) -> None:
    """Background task entry point (own sessions). Always ends in `ready` or `failed`."""
    try:
        try:
            async with asyncio.timeout(INGEST_TIMEOUT):
                await _ingest(document_id)
        except TimeoutError as exc:
            raise IngestionError("Processing timed out") from exc
        logger.info("ingest_ok document_id=%s", document_id)
    except BaseException as exc:
        message = (
            str(exc)
            if isinstance(exc, IngestionError)
            else "Could not process this document. Please try again or upload a different file."
        )
        if not isinstance(exc, IngestionError):
            logger.exception("ingest_failed document_id=%s", document_id, exc_info=exc)
        try:
            await asyncio.shield(
                _set_status(document_id, status=DocumentStatus.failed, error=message[:300])
            )
        except Exception:
            logger.exception("ingest_status_update_failed document_id=%s", document_id)
        if not isinstance(exc, Exception):
            raise


async def cleanup_stale_processing() -> int:
    """On startup: documents stuck in `processing` for > 10 minutes become `failed`."""
    cutoff = datetime.now(UTC) - STALE_AFTER
    async with SessionFactory() as session:
        result = await session.execute(
            update(Document)
            .where(Document.status == DocumentStatus.processing, Document.created_at < cutoff)
            .values(status=DocumentStatus.failed, error="Processing was interrupted")
        )
        await session.commit()
        return result.rowcount or 0
