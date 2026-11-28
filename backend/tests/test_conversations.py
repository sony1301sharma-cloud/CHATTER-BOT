import uuid

import pytest


async def _create(client, user, title=None):
    r = await client.post(
        "/api/conversations", json={"title": title} if title else {}, headers=user.headers
    )
    assert r.status_code == 201, r.text
    return r.json()


async def test_requires_auth(client):
    assert (await client.get("/api/conversations")).status_code == 401
    assert (await client.post("/api/conversations", json={})).status_code == 401


async def test_create_get_rename_delete(client, make_user, make_message):
    u = await make_user()
    conv = await _create(client, u)
    assert conv["title"] == "New chat"
    assert set(conv) == {"id", "title", "created_at", "updated_at"}

    titled = await _create(client, u, "  Hello  ")
    assert titled["title"] == "Hello"

    await make_message(conv["id"], "user", "question")
    await make_message(conv["id"], "assistant", "answer", citations=[{"n": 1}], feedback=1)

    r = await client.get(f"/api/conversations/{conv['id']}", headers=u.headers)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"id", "title", "created_at", "updated_at", "documents", "messages"}
    assert body["documents"] == []
    assert [m["role"] for m in body["messages"]] == ["user", "assistant"]
    m = body["messages"][1]
    assert set(m) == {
        "id",
        "role",
        "content",
        "status",
        "citations",
        "tool_calls",
        "feedback",
        "created_at",
    }
    assert m["citations"] == [{"n": 1}] and m["tool_calls"] == [] and m["feedback"] == 1
    assert m["status"] == "complete"

    r = await client.patch(
        f"/api/conversations/{conv['id']}", json={"title": "Renamed"}, headers=u.headers
    )
    assert r.status_code == 200 and r.json()["title"] == "Renamed"

    r = await client.patch(
        f"/api/conversations/{conv['id']}", json={"title": "   "}, headers=u.headers
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"

    r = await client.delete(f"/api/conversations/{conv['id']}", headers=u.headers)
    assert r.status_code == 204
    r = await client.get(f"/api/conversations/{conv['id']}", headers=u.headers)
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"


async def test_list_pagination_newest_first(client, make_user):
    u = await make_user()
    created = [await _create(client, u, f"c{i}") for i in range(5)]
    expected = [c["id"] for c in reversed(created)]

    r = await client.get("/api/conversations", params={"limit": 2}, headers=u.headers)
    page1 = r.json()
    assert [i["id"] for i in page1["items"]] == expected[:2]
    assert set(page1["items"][0]) == {"id", "title", "updated_at"}
    assert page1["next_cursor"]

    r = await client.get(
        "/api/conversations",
        params={"limit": 2, "cursor": page1["next_cursor"]},
        headers=u.headers,
    )
    page2 = r.json()
    assert [i["id"] for i in page2["items"]] == expected[2:4]

    r = await client.get(
        "/api/conversations",
        params={"limit": 2, "cursor": page2["next_cursor"]},
        headers=u.headers,
    )
    page3 = r.json()
    assert [i["id"] for i in page3["items"]] == expected[4:]
    assert page3["next_cursor"] is None

    r = await client.get("/api/conversations", params={"cursor": "garbage"}, headers=u.headers)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error" and "cursor" in err["fields"]
    # a naive timestamp is read as UTC rather than crashing the comparison
    r = await client.get(
        "/api/conversations", params={"cursor": "2999-01-01T00:00:00"}, headers=u.headers
    )
    assert r.status_code == 200 and len(r.json()["items"]) == 5
    r = await client.get("/api/conversations", params={"limit": 0}, headers=u.headers)
    assert r.status_code == 422


async def test_attach_detach_documents(client, make_user, make_document):
    u = await make_user()
    conv = await _create(client, u)
    doc = await make_document(u.id, "dbms.pdf")

    url = f"/api/conversations/{conv['id']}/documents"
    assert (
        await client.post(url, json={"document_id": str(doc.id)}, headers=u.headers)
    ).status_code == 204
    # idempotent
    assert (
        await client.post(url, json={"document_id": str(doc.id)}, headers=u.headers)
    ).status_code == 204

    body = (await client.get(f"/api/conversations/{conv['id']}", headers=u.headers)).json()
    assert len(body["documents"]) == 1
    d = body["documents"][0]
    assert d["id"] == str(doc.id) and d["filename"] == "dbms.pdf" and d["status"] == "ready"
    assert set(d) == {
        "id",
        "filename",
        "mime_type",
        "size_bytes",
        "page_count",
        "status",
        "error",
        "created_at",
    }

    r = await client.delete(f"{url}/{doc.id}", headers=u.headers)
    assert r.status_code == 204
    body = (await client.get(f"/api/conversations/{conv['id']}", headers=u.headers)).json()
    assert body["documents"] == []

    # unknown document -> 404
    r = await client.post(url, json={"document_id": str(uuid.uuid4())}, headers=u.headers)
    assert r.status_code == 404
    r = await client.post(url, json={"document_id": "nope"}, headers=u.headers)
    assert r.status_code == 422


async def test_deleting_conversation_keeps_documents_and_removes_messages(
    client, make_user, make_document, make_message
):
    from sqlalchemy import func, select

    from app.db import SessionFactory
    from app.models import Document, Message

    u = await make_user()
    conv = await _create(client, u)
    doc = await make_document(u.id)
    await make_message(conv["id"])
    await client.post(
        f"/api/conversations/{conv['id']}/documents",
        json={"document_id": str(doc.id)},
        headers=u.headers,
    )
    assert (
        await client.delete(f"/api/conversations/{conv['id']}", headers=u.headers)
    ).status_code == 204
    async with SessionFactory() as s:
        assert await s.scalar(select(func.count()).select_from(Message)) == 0
        assert await s.scalar(select(func.count()).select_from(Document)) == 1


async def test_feedback(client, make_user, make_message):
    u = await make_user()
    conv = await _create(client, u)
    msg = await make_message(conv["id"], "assistant", "answer")

    for value in (1, -1, 0):
        r = await client.post(
            f"/api/messages/{msg.id}/feedback", json={"value": value}, headers=u.headers
        )
        assert r.status_code == 204
        body = (await client.get(f"/api/conversations/{conv['id']}", headers=u.headers)).json()
        assert body["messages"][0]["feedback"] == value

    r = await client.post(f"/api/messages/{msg.id}/feedback", json={"value": 2}, headers=u.headers)
    assert r.status_code == 422
    r = await client.post(
        f"/api/messages/{uuid.uuid4()}/feedback", json={"value": 1}, headers=u.headers
    )
    assert r.status_code == 404


async def test_list_only_returns_own_conversations(client, make_user):
    a, b = await make_user(), await make_user()
    await _create(client, a, "A's")
    await _create(client, b, "B's")
    items = (await client.get("/api/conversations", headers=a.headers)).json()["items"]
    assert [i["title"] for i in items] == ["A's"]


@pytest.mark.parametrize("method", ["get", "patch", "delete"])
async def test_cross_user_conversation_is_404(client, make_user, method):
    a, b = await make_user(), await make_user()
    conv = await _create(client, a)
    kwargs = {"json": {"title": "hijack"}} if method == "patch" else {}
    r = await getattr(client, method)(
        f"/api/conversations/{conv['id']}", headers=b.headers, **kwargs
    )
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    # still intact for the owner
    assert (
        await client.get(f"/api/conversations/{conv['id']}", headers=a.headers)
    ).status_code == 200


async def test_cross_user_attach_detach_and_feedback_are_404(
    client, make_user, make_document, make_message
):
    a, b = await make_user(), await make_user()
    conv_a = await _create(client, a)
    conv_b = await _create(client, b)
    doc_a = await make_document(a.id)
    msg_a = await make_message(conv_a["id"], "assistant", "secret")

    # B attaches A's document to B's conversation -> 404
    r = await client.post(
        f"/api/conversations/{conv_b['id']}/documents",
        json={"document_id": str(doc_a.id)},
        headers=b.headers,
    )
    assert r.status_code == 404
    # B attaches B's own doc to A's conversation -> 404
    doc_b = await make_document(b.id)
    r = await client.post(
        f"/api/conversations/{conv_a['id']}/documents",
        json={"document_id": str(doc_b.id)},
        headers=b.headers,
    )
    assert r.status_code == 404
    # B detaches from A's conversation -> 404
    r = await client.delete(
        f"/api/conversations/{conv_a['id']}/documents/{doc_a.id}", headers=b.headers
    )
    assert r.status_code == 404
    # B sets feedback on A's message -> 404
    r = await client.post(
        f"/api/messages/{msg_a.id}/feedback", json={"value": 1}, headers=b.headers
    )
    assert r.status_code == 404
    # B's conversation has no documents
    body = (await client.get(f"/api/conversations/{conv_b['id']}", headers=b.headers)).json()
    assert body["documents"] == []
