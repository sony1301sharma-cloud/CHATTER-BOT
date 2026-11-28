import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotFoundError
from app.models import Conversation, ConversationDocument, Document, Message


def parse_cursor(cursor: str) -> datetime:
    # A "+" in a query string decodes to a space; restore it.
    try:
        parsed = datetime.fromisoformat(cursor.strip().replace(" ", "+"))
    except ValueError as exc:
        raise AppError(
            422,
            "validation_error",
            "Request validation failed",
            fields={"cursor": "Invalid cursor"},
        ) from exc
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed


async def list_conversations(
    session: AsyncSession, user_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[Conversation], str | None]:
    stmt = select(Conversation).where(Conversation.user_id == user_id)
    if cursor:
        stmt = stmt.where(Conversation.updated_at < parse_cursor(cursor))
    stmt = stmt.order_by(Conversation.updated_at.desc(), Conversation.id.desc()).limit(limit + 1)
    rows = list((await session.scalars(stmt)).all())
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = rows[-1].updated_at.isoformat()
    return rows, next_cursor


async def create_conversation(
    session: AsyncSession, user_id: uuid.UUID, title: str | None
) -> Conversation:
    conv = Conversation(user_id=user_id)
    if title and title.strip():
        conv.title = title.strip()
    session.add(conv)
    await session.flush()
    await session.refresh(conv)
    return conv


async def get_owned(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID
) -> Conversation:
    """Fetch a conversation owned by user_id, else 404 (never reveals other users data)."""
    conv = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id, Conversation.user_id == user_id
        )
    )
    if conv is None:
        raise NotFoundError("Conversation not found")
    return conv


async def get_detail(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID
) -> tuple[Conversation, list[Document], list[Message]]:
    conv = await get_owned(session, user_id, conversation_id)
    docs = (
        await session.scalars(
            select(Document)
            .join(ConversationDocument, ConversationDocument.document_id == Document.id)
            .where(ConversationDocument.conversation_id == conv.id, Document.user_id == user_id)
            .order_by(Document.created_at)
        )
    ).all()
    msgs = (
        await session.scalars(
            select(Message).where(Message.conversation_id == conv.id).order_by(Message.created_at)
        )
    ).all()
    return conv, list(docs), list(msgs)


async def rename(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID, title: str
) -> Conversation:
    conv = await get_owned(session, user_id, conversation_id)
    conv.title = title
    await session.flush()
    return conv


async def delete_conversation(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID
) -> None:
    conv = await get_owned(session, user_id, conversation_id)
    await session.execute(delete(Conversation).where(Conversation.id == conv.id))


async def _get_owned_document(
    session: AsyncSession, user_id: uuid.UUID, document_id: uuid.UUID
) -> Document:
    doc = await session.scalar(
        select(Document).where(Document.id == document_id, Document.user_id == user_id)
    )
    if doc is None:
        raise NotFoundError("Document not found")
    return doc


async def attach_document(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID, document_id: uuid.UUID
) -> None:
    conv = await get_owned(session, user_id, conversation_id)
    doc = await _get_owned_document(session, user_id, document_id)
    await session.execute(
        pg_insert(ConversationDocument)
        .values(conversation_id=conv.id, document_id=doc.id)
        .on_conflict_do_nothing()
    )


async def detach_document(
    session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID, document_id: uuid.UUID
) -> None:
    conv = await get_owned(session, user_id, conversation_id)
    doc = await _get_owned_document(session, user_id, document_id)
    await session.execute(
        delete(ConversationDocument).where(
            ConversationDocument.conversation_id == conv.id,
            ConversationDocument.document_id == doc.id,
        )
    )


async def set_feedback(
    session: AsyncSession, user_id: uuid.UUID, message_id: uuid.UUID, value: int
) -> None:
    msg = await session.scalar(
        select(Message)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Message.id == message_id, Conversation.user_id == user_id)
    )
    if msg is None:
        raise NotFoundError("Message not found")
    msg.feedback = value
