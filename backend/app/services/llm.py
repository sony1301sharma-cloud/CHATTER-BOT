"""Gemini chat / embeddings factories and the primary -> fallback router.

Tests monkeypatch `build_chat_model` and `get_embeddings`; nothing else talks to Gemini.
"""

import logging
import time
from collections.abc import AsyncIterator, Sequence
from typing import Any

from langchain_core.messages import AIMessageChunk, BaseMessage, HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings

from app.config import get_settings

logger = logging.getLogger("chatter.llm")


def build_chat_model(model: str) -> Any:
    s = get_settings()
    return ChatGoogleGenerativeAI(
        model=model,
        google_api_key=s.google_api_key or None,
        max_retries=1,
        timeout=30,
    )


def get_embeddings() -> Any:
    s = get_settings()
    return GoogleGenerativeAIEmbeddings(
        model=s.gemini_embedding_model,
        google_api_key=s.google_api_key or None,
        output_dimensionality=s.embedding_dim,
    )


def chunk_text(chunk: BaseMessage) -> str:
    """Visible text of a (possibly block-structured) message; thinking blocks are skipped."""
    content = chunk.content
    if isinstance(content, str):
        return content
    parts: list[str] = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
        elif isinstance(block, dict) and block.get("type") == "text":
            parts.append(str(block.get("text", "")))
    return "".join(parts)


def log_llm_call(model: str, started: float, usage: dict[str, Any] | None, kind: str) -> None:
    usage = usage or {}
    logger.info(
        "llm_call",
        extra={
            "fields": {
                "kind": kind,
                "model": model,
                "latency_ms": round((time.perf_counter() - started) * 1000),
                "input_tokens": usage.get("input_tokens"),
                "output_tokens": usage.get("output_tokens"),
            }
        },
    )


class LLMRouter:
    """Streams from the primary model; if it fails before emitting anything, uses the fallback.

    `model_used` records which model actually answered (manual fallback so we can report it).
    """

    def __init__(self, tools: Sequence[Any]) -> None:
        s = get_settings()
        self.names = [s.gemini_chat_model, s.gemini_fallback_model]
        self._tools = list(tools)
        self.model_used: str = self.names[0]

    def _runnable(self, name: str, with_tools: bool) -> Any:
        llm = build_chat_model(name)
        return llm.bind_tools(self._tools) if (with_tools and self._tools) else llm

    async def astream(
        self, messages: list[BaseMessage], with_tools: bool = True
    ) -> AsyncIterator[AIMessageChunk]:
        last_exc: Exception | None = None
        for name in self.names:
            emitted = False
            started = time.perf_counter()
            final_usage: dict[str, Any] | None = None
            try:
                async for chunk in self._runnable(name, with_tools).astream(messages):
                    emitted = True
                    self.model_used = name
                    if getattr(chunk, "usage_metadata", None):
                        final_usage = chunk.usage_metadata
                    yield chunk
                log_llm_call(name, started, final_usage, "chat")
                return
            except Exception as exc:
                if emitted:
                    raise
                last_exc = exc
                logger.warning("llm_failed model=%s error=%s", name, type(exc).__name__)
        assert last_exc is not None
        raise last_exc


async def quick_completion(prompt: str, text: str) -> str:
    """One-shot call on the cheap fallback model (titles, rewriting, summaries)."""
    started = time.perf_counter()
    name = get_settings().gemini_fallback_model
    resp = await build_chat_model(name).ainvoke([SystemMessage(prompt), HumanMessage(text)])
    log_llm_call(name, started, getattr(resp, "usage_metadata", None), "aux")
    return chunk_text(resp).strip()
