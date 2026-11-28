"""Tool-calling agent loop producing SSE events (hand-written; no AgentExecutor)."""

import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Request
from langchain_core.messages import (
    AIMessageChunk,
    BaseMessage,
    HumanMessage,
    SystemMessage,
    ToolMessage,
)
from sqlalchemy import func, select, update
from sse_starlette import ServerSentEvent

from app.db import SessionFactory
from app.models import (
    Conversation,
    ConversationDocument,
    Document,
    DocumentStatus,
    Message,
    MessageStatus,
)
from app.services import llm, memory
from app.services.citations import SourceRegistry
from app.tools.datetime_tool import make_datetime_tool
from app.tools.news import make_news_tool
from app.tools.search_documents import make_search_documents_tool

logger = logging.getLogger("chatter.agent")

MAX_ROUNDS = 4
_background: set[asyncio.Task[Any]] = set()


def sse(event: str, data: dict[str, Any]) -> ServerSentEvent:
    return ServerSentEvent(event=event, data=json.dumps(data, default=str))


def system_prompt(doc_names: list[str]) -> str:
    try:
        now = datetime.now(ZoneInfo("Asia/Kolkata"))
    except ZoneInfoNotFoundError:
        now = datetime.now(UTC)
    today = now.strftime("%A, %d %B %Y")
    docs = ("yes: " + ", ".join(doc_names)) if doc_names else "no"
    return memory.load_prompt("system").replace("{today}", today).replace("{has_documents}", docs)


async def _save_assistant(
    assistant_id: uuid.UUID,
    conversation_id: uuid.UUID,
    **fields: Any,
) -> None:
    async with SessionFactory() as session:
        await session.execute(update(Message).where(Message.id == assistant_id).values(**fields))
        await session.execute(
            update(Conversation)
            .where(Conversation.id == conversation_id)
            .values(updated_at=func.clock_timestamp())
        )
        await session.commit()


async def _summarize_later(conversation_id: uuid.UUID) -> None:
    task = asyncio.create_task(memory.maybe_summarize(conversation_id))
    _background.add(task)
    task.add_done_callback(_background.discard)


def _usage(gathered: AIMessageChunk | None) -> tuple[int, int]:
    u = getattr(gathered, "usage_metadata", None) or {}
    return int(u.get("input_tokens") or 0), int(u.get("output_tokens") or 0)


async def run_turn(
    *,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    user_message_id: uuid.UUID,
    assistant_message_id: uuid.UUID,
    user_text: str,
    first_exchange: bool,
    request: Request,
) -> AsyncIterator[ServerSentEvent]:
    started = time.perf_counter()
    yield sse(
        "meta",
        {
            "conversation_id": conversation_id,
            "user_message_id": user_message_id,
            "assistant_message_id": assistant_message_id,
        },
    )

    registry = SourceRegistry()
    answer = ""
    tool_log: list[dict[str, Any]] = []
    tokens_in = tokens_out = 0
    router: llm.LLMRouter | None = None
    title_task: asyncio.Task[str] | None = None
    saved_final = False  # a terminal status (complete/stopped/error) has been written

    def latency() -> int:
        return round((time.perf_counter() - started) * 1000)

    async def save(status: MessageStatus) -> tuple[str, list[dict[str, Any]]]:
        nonlocal saved_final
        final_text, citations = registry.finalize(answer)
        await _save_assistant(
            assistant_message_id,
            conversation_id,
            content=final_text,
            status=status,
            citations=citations,
            tool_calls=tool_log,
            model=router.model_used if router else None,
            input_tokens=tokens_in,
            output_tokens=tokens_out,
            latency_ms=latency(),
        )
        saved_final = True
        return final_text, citations

    try:
        # ---- context ----
        async with SessionFactory() as session:
            conv = await session.get(Conversation, conversation_id)
            assert conv is not None
            hist = await memory.history(session, conv, {user_message_id, assistant_message_id})
            docs = (
                await session.execute(
                    select(Document.id, Document.filename)
                    .join(ConversationDocument, ConversationDocument.document_id == Document.id)
                    .where(
                        ConversationDocument.conversation_id == conversation_id,
                        Document.user_id == user_id,
                        Document.status == DocumentStatus.ready,
                    )
                )
            ).all()

        if first_exchange:
            title_task = asyncio.create_task(memory.generate_title(user_text))

        tools: list[Any] = [make_news_tool(registry), make_datetime_tool()]
        if docs:
            recent = [m for m in hist if m.type in ("human", "ai")]
            tools.insert(
                0,
                make_search_documents_tool(user_id, [d.id for d in docs], registry, recent),
            )
        tool_map = {t.name: t for t in tools}
        router = llm.LLMRouter(tools)
        messages: list[BaseMessage] = [
            SystemMessage(system_prompt([d.filename for d in docs])),
            *hist,
            HumanMessage(user_text),
        ]

        # ---- agent loop ----
        for round_no in range(MAX_ROUNDS):
            gathered: AIMessageChunk | None = None
            sep_pending = bool(answer) and not answer[-1].isspace()
            async for chunk in router.astream(messages, with_tools=round_no < MAX_ROUNDS - 1):
                if await request.is_disconnected():
                    await save(MessageStatus.stopped)
                    return
                text = llm.chunk_text(chunk)
                if text:
                    if sep_pending:
                        text, sep_pending = "\n\n" + text, False
                    answer += text
                    yield sse("token", {"delta": text})
                gathered = chunk if gathered is None else gathered + chunk
            i, o = _usage(gathered)
            tokens_in, tokens_out = tokens_in + i, tokens_out + o
            if gathered is None or not gathered.tool_calls or round_no == MAX_ROUNDS - 1:
                break

            messages.append(gathered)
            for call in gathered.tool_calls:
                call_id = call.get("id") or uuid.uuid4().hex
                name, args = call["name"], call.get("args") or {}
                yield sse("tool_start", {"id": call_id, "name": name, "input": args})
                registry.last_tool_info = None
                tool = tool_map.get(name)
                if tool is None:
                    result = f"TOOL_ERROR: unknown tool '{name}'."
                    info: dict[str, Any] = {"summary": "unknown tool", "source_count": 0}
                else:
                    try:
                        result = str(await tool.ainvoke(args))
                    except Exception as exc:
                        logger.warning("tool_failed name=%s error=%s", name, type(exc).__name__)
                        result = f"TOOL_ERROR: {name} failed."
                        registry.last_tool_info = {"summary": "failed", "source_count": 0}
                    info = registry.last_tool_info or {"summary": "done", "source_count": 0}
                tool_log.append({"name": name, "input": args, "summary": info["summary"]})
                yield sse(
                    "tool_end",
                    {
                        "id": call_id,
                        "name": name,
                        "summary": info["summary"],
                        "source_count": info["source_count"],
                    },
                )
                messages.append(ToolMessage(content=result, tool_call_id=call_id, name=name))

        # ---- finish ----
        final_text, citations = await save(MessageStatus.complete)
        yield sse("citations", {"items": citations})
        if title_task:
            title = await title_task
            async with SessionFactory() as session:
                result = await session.execute(
                    update(Conversation)
                    .where(
                        Conversation.id == conversation_id,
                        Conversation.title == memory.DEFAULT_TITLE,  # user may have renamed it
                    )
                    .values(title=title)
                )
                await session.commit()
            if result.rowcount:
                yield sse("title", {"conversation_id": conversation_id, "title": title})
        # Fire-and-forget before `done`: the client may close the stream right after it.
        await _summarize_later(conversation_id)
        yield sse(
            "done",
            {
                "assistant_message_id": assistant_message_id,
                "final_content": final_text,
                "model": router.model_used,
                "latency_ms": latency(),
                "input_tokens": tokens_in,
                "output_tokens": tokens_out,
                "status": "complete",
            },
        )

    except Exception as exc:
        logger.exception("agent_turn_failed", exc_info=exc)
        saved_final = True  # never downgrade an error to `stopped` below
        try:
            await save(MessageStatus.error)
        except Exception:
            logger.exception("agent_save_failed")
        yield sse(
            "error",
            {"code": "llm_error", "message": "The assistant failed to respond. Please try again."},
        )
    finally:
        # Also runs on CancelledError / GeneratorExit (client went away): keep the partial answer
        # unless a final status was already written. No `yield` here; the write uses a fresh
        # session and is shielded so a second cancellation cannot interrupt it.
        if title_task and not title_task.done():
            title_task.cancel()
        if not saved_final:
            saved_final = True
            try:
                await asyncio.shield(save(MessageStatus.stopped))
            except Exception:
                logger.exception("agent_stop_save_failed")
