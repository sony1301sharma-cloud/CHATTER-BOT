"""History window, rolling summary and auto-title."""

import logging
import re
import uuid
from collections.abc import Collection
from pathlib import Path

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from sqlalchemy import func, select

from app.db import SessionFactory
from app.models import Conversation, Message, MessageRole, MessageStatus
from app.services import llm
from app.services.citations import strip_markers

logger = logging.getLogger("chatter.memory")

PROMPTS = Path(__file__).resolve().parent.parent / "prompts"
WINDOW = 12
SUMMARY_THRESHOLD = 24
DEFAULT_TITLE = "New chat"


def load_prompt(name: str) -> str:
    return (PROMPTS / f"{name}.md").read_text("utf-8").strip()


async def history(
    session, conversation: Conversation, exclude_ids: Collection[uuid.UUID] = ()
) -> list[BaseMessage]:
    """Summary (as a system note) + the last 12 complete/stopped messages, oldest first."""
    stmt = select(Message).where(
        Message.conversation_id == conversation.id,
        Message.status.in_([MessageStatus.complete, MessageStatus.stopped]),
        Message.content != "",
    )
    if exclude_ids:
        stmt = stmt.where(Message.id.notin_(list(exclude_ids)))
    rows = (await session.scalars(stmt.order_by(Message.created_at.desc()).limit(WINDOW))).all()
    out: list[BaseMessage] = []
    if conversation.summary:
        out.append(SystemMessage(f"Summary of the earlier conversation: {conversation.summary}"))
    for m in reversed(rows):
        if m.role == MessageRole.user:
            out.append(HumanMessage(m.content))
        else:  # drop stale [n] markers: their numbering belongs to that earlier turn
            out.append(AIMessage(strip_markers(m.content)))
    return out


def clean_title(raw: str, fallback_text: str) -> str:
    title = re.sub(r"\s+", " ", raw.splitlines()[0] if raw.strip() else "").strip(" \"'`*#.")
    if not title:
        title = " ".join(fallback_text.split()[:6]).strip(" .")
    return (title or DEFAULT_TITLE)[:100]


async def generate_title(user_text: str) -> str:
    try:
        raw = await llm.quick_completion(load_prompt("title"), user_text[:2000])
    except Exception as exc:
        logger.warning("title_failed error=%s", type(exc).__name__)
        raw = ""
    return clean_title(raw, user_text)


async def maybe_summarize(conversation_id: uuid.UUID) -> None:
    """After a turn: if > 24 messages, fold everything older than the last 12 into the summary."""
    try:
        async with SessionFactory() as session:
            total = await session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.conversation_id == conversation_id)
            )
            if not total or total <= SUMMARY_THRESHOLD:
                return
            conv = await session.get(Conversation, conversation_id)
            if conv is None:
                return
            older = (
                await session.scalars(
                    select(Message)
                    .where(
                        Message.conversation_id == conversation_id,
                        Message.status != MessageStatus.error,
                        Message.content != "",
                    )
                    .order_by(Message.created_at.desc())
                    .offset(WINDOW)
                    .limit(24)
                )
            ).all()
            if not older:
                return
            transcript = "\n".join(f"{m.role.value}: {m.content[:800]}" for m in reversed(older))
            prior = f"Previous summary:\n{conv.summary}\n\n" if conv.summary else ""
            text = await llm.quick_completion(
                load_prompt("summary"), f"{prior}Messages to fold in:\n{transcript}"
            )
            if text:
                conv.summary = text[:2000]
                await session.commit()
    except Exception as exc:
        logger.warning("summarize_failed error=%s", type(exc).__name__)
