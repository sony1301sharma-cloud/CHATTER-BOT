"""Fakes for Gemini chat and embeddings (tests never touch the network)."""

import math
import re
import zlib
from typing import Any

from langchain_core.messages import AIMessage, AIMessageChunk

DIM = 768


def embed(text: str) -> list[float]:
    vec = [0.0] * DIM
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        vec[zlib.crc32(tok.encode()) % DIM] += 1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


class FakeEmbeddings:
    async def aembed_documents(self, texts: list[str], **_: Any) -> list[list[float]]:
        return [embed(t) for t in texts]

    async def aembed_query(self, text: str, **_: Any) -> list[float]:
        return embed(text)


class FakeChat:
    """Scripted chat model. `rounds` is a list of chunk lists, one per `astream` call."""

    def __init__(self) -> None:
        self.rounds: list[list[AIMessageChunk]] = []
        self.invoke_reply = "Fake Title Here"
        self.stream_calls = 0
        self.after_chunk: Any = None  # optional hook(chunk_index) used by stop tests

    def script(self, *rounds: list[AIMessageChunk]) -> None:
        self.rounds = list(rounds)

    def bind_tools(self, tools: Any) -> "FakeChat":
        return self

    async def astream(self, messages: Any):
        self.stream_calls += 1
        for i, chunk in enumerate(self.rounds.pop(0)):
            if self.after_chunk:
                self.after_chunk(i)
            yield chunk

    async def ainvoke(self, messages: Any) -> AIMessage:
        return AIMessage(content=self.invoke_reply)


def text_chunk(text: str, **kw: Any) -> AIMessageChunk:
    return AIMessageChunk(content=text, **kw)


def tool_call_chunk(name: str, args_json: str, call_id: str = "call-1") -> AIMessageChunk:
    return AIMessageChunk(
        content="",
        tool_call_chunks=[{"name": name, "args": args_json, "id": call_id, "index": 0}],
    )
