import json
import uuid

from app.config import get_settings
from app.db import SessionFactory
from app.models import (
    Chunk,
    Conversation,
    Document,
    DocumentStatus,
    Message,
    MessageRole,
    MessageStatus,
)
from app.services import agent, llm
from tests.fakes import FakeChat, embed, text_chunk, tool_call_chunk


def parse_sse(body: str) -> list[tuple[str, dict]]:
    events = []
    for block in body.replace("\r\n", "\n").split("\n\n"):
        name, data = None, None
        for line in block.split("\n"):
            if line.startswith("event:"):
                name = line[6:].strip()
            elif line.startswith("data:"):
                data = line[5:].strip()
        if name:
            events.append((name, json.loads(data)))
    return events


async def _seed_doc(client, user, conv_id):
    uid = uuid.UUID(user.id)
    async with SessionFactory() as s:
        doc = Document(
            user_id=uid,
            filename="dbms.pdf",
            stored_path="x/y.pdf",
            mime_type="application/pdf",
            size_bytes=1,
            page_count=9,
            status=DocumentStatus.ready,
        )
        s.add(doc)
        await s.flush()
        rows = [
            ("transactions provide atomicity and isolation", 7),
            ("indexes speed up lookups", 9),
        ]
        for i, (txt, page) in enumerate(rows):
            s.add(
                Chunk(
                    document_id=doc.id,
                    user_id=uid,
                    chunk_index=i,
                    page=page,
                    content=txt,
                    embedding=embed(txt),
                    metadata_={},
                )
            )
        await s.commit()
        doc_id = doc.id
    r = await client.post(
        f"/api/conversations/{conv_id}/documents",
        headers=user.headers,
        json={"document_id": str(doc_id)},
    )
    assert r.status_code == 204


async def test_sse_rag_flow(client, make_user, fake_chat: FakeChat):
    user = await make_user()
    conv = (await client.post("/api/conversations", headers=user.headers, json={})).json()
    await _seed_doc(client, user, conv["id"])
    fake_chat.script(
        [tool_call_chunk("search_documents", '{"query": "what is isolation?"}')],
        [text_chunk("Isolation keeps transactions apart "), text_chunk("[1]. Bogus marker [9].")],
    )
    r = await client.post(
        "/api/chat/stream",
        headers=user.headers,
        json={"conversation_id": conv["id"], "content": "What is isolation?"},
    )
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(r.text)
    names = [n for n, _ in events]
    assert names[0] == "meta" and names[1:3] == ["tool_start", "tool_end"]
    assert names[3:-3] == ["token"] * (len(names) - 6) and names.count("token") >= 2
    assert names[-3:] == ["citations", "title", "done"]
    by_name = dict(events)
    assert by_name["tool_start"]["name"] == "search_documents"
    assert by_name["tool_end"]["summary"].startswith("2 passages from 1 document")
    meta, citations = events[0][1], by_name["citations"]["items"]
    assert len(citations) == 1
    c = citations[0]
    assert c["n"] == 1 and c["type"] == "document" and c["filename"] == "dbms.pdf"
    assert c["page"] in (7, 9) and c["snippet"] and c["url"] is None
    done = events[-1][1]
    assert done["status"] == "complete" and done["final_content"].startswith("Isolation keeps")
    assert set(done) == {
        "assistant_message_id",
        "final_content",
        "model",
        "latency_ms",
        "input_tokens",
        "output_tokens",
        "status",
    }
    assert by_name["title"] == {"conversation_id": conv["id"], "title": "Fake Title Here"}

    async with SessionFactory() as s:
        msg = await s.get(Message, uuid.UUID(meta["assistant_message_id"]))
        assert msg.content == done["final_content"]
        assert msg.status == MessageStatus.complete
        assert msg.citations == citations
        assert msg.tool_calls[0]["name"] == "search_documents"
        assert set(msg.tool_calls[0]) == {"name", "input", "summary"}
        assert (await s.get(Conversation, uuid.UUID(conv["id"]))).title == "Fake Title Here"
    detail = (await client.get(f"/api/conversations/{conv['id']}", headers=user.headers)).json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert detail["messages"][1]["citations"] == citations


async def test_sse_creates_conversation_and_second_turn_has_no_title(client, make_user, fake_chat):
    user = await make_user()
    fake_chat.script([text_chunk("Hello there")])
    r = await client.post("/api/chat/stream", headers=user.headers, json={"content": "hi"})
    events = parse_sse(r.text)
    assert [n for n, _ in events] == ["meta", "token", "citations", "title", "done"]
    conv_id = events[0][1]["conversation_id"]
    fake_chat.script([text_chunk("Again")])
    r2 = await client.post(
        "/api/chat/stream",
        headers=user.headers,
        json={"conversation_id": conv_id, "content": "more"},
    )
    assert "title" not in [n for n, _ in parse_sse(r2.text)]


async def test_sse_validation_and_isolation(client, make_user, fake_chat):
    a, b = await make_user(), await make_user()
    conv = (await client.post("/api/conversations", headers=a.headers, json={})).json()
    r = await client.post(
        "/api/chat/stream", headers=b.headers, json={"conversation_id": conv["id"], "content": "x"}
    )
    assert r.status_code == 404
    bad = await client.post("/api/chat/stream", headers=a.headers, json={"content": ""})
    assert bad.status_code == 422
    assert (await client.post("/api/chat/stream", json={"content": "x"})).status_code == 401


class _Down(FakeChat):
    async def astream(self, messages):
        raise RuntimeError("upstream exploded")
        yield


async def test_sse_llm_error_saves_error_status(client, make_user, monkeypatch):
    monkeypatch.setattr(llm, "build_chat_model", lambda name: _Down())
    user = await make_user()
    r = await client.post("/api/chat/stream", headers=user.headers, json={"content": "hi"})
    events = parse_sse(r.text)
    assert [n for n, _ in events] == ["meta", "error"]
    assert "exploded" not in json.dumps(events[1][1])
    async with SessionFactory() as s:
        msg = await s.get(Message, uuid.UUID(events[0][1]["assistant_message_id"]))
        assert msg.status == MessageStatus.error


async def test_fallback_model_is_recorded(client, make_user, monkeypatch):
    good = FakeChat()
    good.script([text_chunk("from fallback")])
    s = get_settings()
    monkeypatch.setattr(
        llm, "build_chat_model", lambda name: _Down() if name == s.gemini_chat_model else good
    )
    user = await make_user()
    r = await client.post("/api/chat/stream", headers=user.headers, json={"content": "hi"})
    done = dict(parse_sse(r.text))["done"]
    assert done["model"] == s.gemini_fallback_model and done["final_content"] == "from fallback"


class _FakeRequest:
    """Reports a disconnect once `limit` polls have happened."""

    def __init__(self, limit: int) -> None:
        self.polls, self.limit = 0, limit

    async def is_disconnected(self) -> bool:
        self.polls += 1
        return self.polls > self.limit


async def test_disconnect_saves_partial_as_stopped(make_user, fake_chat):
    user = await make_user()
    uid = uuid.UUID(user.id)
    async with SessionFactory() as s:
        conv = Conversation(user_id=uid)
        s.add(conv)
        await s.flush()
        um = Message(conversation_id=conv.id, role=MessageRole.user, content="q")
        am = Message(
            conversation_id=conv.id,
            role=MessageRole.assistant,
            content="",
            status=MessageStatus.error,
        )
        s.add_all([um, am])
        await s.commit()
        ids = (conv.id, um.id, am.id)
    fake_chat.script([text_chunk("one "), text_chunk("two "), text_chunk("three")])
    seen = []
    async for ev in agent.run_turn(
        user_id=uid,
        conversation_id=ids[0],
        user_message_id=ids[1],
        assistant_message_id=ids[2],
        user_text="q",
        first_exchange=False,
        request=_FakeRequest(limit=2),
    ):
        seen.append(ev.event)
    assert "done" not in seen and seen.count("token") == 2
    async with SessionFactory() as s:
        msg = await s.get(Message, ids[2])
        assert msg.status == MessageStatus.stopped and msg.content == "one two "


class _Connected:
    async def is_disconnected(self) -> bool:
        return False


async def _seed_turn(user, title="New chat"):
    uid = uuid.UUID(user.id)
    async with SessionFactory() as s:
        conv = Conversation(user_id=uid, title=title)
        s.add(conv)
        await s.flush()
        um = Message(conversation_id=conv.id, role=MessageRole.user, content="q")
        am = Message(
            conversation_id=conv.id,
            role=MessageRole.assistant,
            content="",
            status=MessageStatus.error,
        )
        s.add_all([um, am])
        await s.commit()
        return uid, conv.id, um.id, am.id


def _turn(ids, *, first=False):
    uid, conv_id, um_id, am_id = ids
    return agent.run_turn(
        user_id=uid,
        conversation_id=conv_id,
        user_message_id=um_id,
        assistant_message_id=am_id,
        user_text="q",
        first_exchange=first,
        request=_Connected(),
    )


async def test_aclose_mid_stream_saves_stopped_with_partial(make_user, fake_chat):
    ids = await _seed_turn(await make_user())
    fake_chat.script([text_chunk("one "), text_chunk("two "), text_chunk("three")])
    gen = _turn(ids)
    seen = []
    async for ev in gen:
        seen.append(ev.event)
        if seen.count("token") == 2:
            break
    await gen.aclose()
    async with SessionFactory() as s:
        msg = await s.get(Message, ids[3])
        assert msg.status == MessageStatus.stopped and msg.content == "one two "


async def test_aclose_after_done_stays_complete(make_user, fake_chat):
    ids = await _seed_turn(await make_user())
    fake_chat.script([text_chunk("all done")])
    gen = _turn(ids)
    async for ev in gen:
        if ev.event == "done":
            break
    await gen.aclose()
    async with SessionFactory() as s:
        msg = await s.get(Message, ids[3])
        assert msg.status == MessageStatus.complete and msg.content == "all done"


async def test_title_not_overwritten_after_user_rename(make_user, fake_chat, monkeypatch):
    from app.services import memory

    ids = await _seed_turn(await make_user())

    async def rename_then_title(user_text):  # the user renames the chat while the turn runs
        async with SessionFactory() as s:
            conv = await s.get(Conversation, ids[1])
            conv.title = "My own title"
            await s.commit()
        return "Auto title"

    monkeypatch.setattr(memory, "generate_title", rename_then_title)
    fake_chat.script([text_chunk("a "), text_chunk("b")])
    events = [ev.event async for ev in _turn(ids, first=True)]
    assert "title" not in events and events[-1] == "done"
    async with SessionFactory() as s:
        assert (await s.get(Conversation, ids[1])).title == "My own title"


async def test_summarisation_is_scheduled_before_done(make_user, fake_chat, monkeypatch):
    ids = await _seed_turn(await make_user())
    scheduled = []

    async def fake_summarize_later(conv_id):
        scheduled.append(conv_id)

    monkeypatch.setattr(agent, "_summarize_later", fake_summarize_later)
    fake_chat.script([text_chunk("hello")])
    gen = _turn(ids)
    async for ev in gen:
        if ev.event == "done":
            break
    assert scheduled == [ids[1]]  # already scheduled while `done` is the last thing yielded
    await gen.aclose()


async def test_history_strips_stale_citation_markers(make_user, make_message):
    from app.services import memory

    user = await make_user()
    ids = await _seed_turn(user)
    await make_message(
        str(ids[1]),
        role="assistant",
        content="Isolation matters [1][2]. See [1, 3] and `a[1]`.",
        status=MessageStatus.complete,
    )
    async with SessionFactory() as s:
        conv = await s.get(Conversation, ids[1])
        hist = await memory.history(s, conv, {ids[2], ids[3]})
    ai = [m for m in hist if m.type == "ai"]
    assert ai and ai[0].content == "Isolation matters. See and `a[1]`."
