import io
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text

from app.config import get_settings
from app.db import SessionFactory
from app.models import Chunk, Document, DocumentStatus
from app.services import ingestion

TEXT = b"Transactions provide atomicity and isolation.\n\n" + b"Indexes speed up lookups. " * 80


async def _upload(client, user, name="notes.txt", data=TEXT, ctype="text/plain", conv_id=None):
    form = {"conversation_id": conv_id} if conv_id else None
    return await client.post(
        "/api/documents",
        headers=user.headers,
        files={"file": (name, io.BytesIO(data), ctype)},
        data=form,
    )


async def test_upload_txt_reaches_ready_and_attaches(client, make_user):
    user = await make_user()
    conv = (await client.post("/api/conversations", headers=user.headers, json={})).json()
    r = await _upload(client, user, conv_id=conv["id"])
    assert r.status_code == 202, r.text
    body = r.json()
    assert body["status"] == "processing" and body["filename"] == "notes.txt"
    assert set(body) == {
        "id",
        "filename",
        "mime_type",
        "size_bytes",
        "page_count",
        "status",
        "error",
        "created_at",
    }
    doc = (await client.get(f"/api/documents/{body['id']}", headers=user.headers)).json()
    assert doc["status"] == "ready", doc
    detail = (await client.get(f"/api/conversations/{conv['id']}", headers=user.headers)).json()
    assert [d["id"] for d in detail["documents"]] == [body["id"]]
    listing = (await client.get("/api/documents", headers=user.headers)).json()
    assert [d["id"] for d in listing["items"]] == [body["id"]]
    async with SessionFactory() as s:
        row = await s.get(Document, uuid.UUID(body["id"]))
        n = len((await s.scalars(select(Chunk).where(Chunk.document_id == row.id))).all())
        assert n >= 1
        # stored under UPLOAD_DIR/{user_id}/{uuid}.txt, never under the user's file name
        path = Path(get_settings().upload_dir) / row.stored_path
        assert path.is_file() and row.stored_path.startswith(user.id + "/")
        assert "notes" not in row.stored_path


async def test_rejects_exe_renamed_as_pdf(client, make_user):
    user = await make_user()
    r = await _upload(client, user, "evil.pdf", b"MZ\x90\x00 not a pdf", "application/pdf")
    assert r.status_code == 415
    assert r.json()["error"]["code"] == "invalid_file"


async def test_rejects_bad_extension_and_mime(client, make_user):
    user = await make_user()
    assert (await _upload(client, user, "a.exe", b"x", "text/plain")).status_code == 415
    assert (await _upload(client, user, "a.pdf", b"%PDF-1", "image/png")).status_code == 415
    assert (await _upload(client, user, "a.txt", b"")).status_code == 400


async def test_rejects_over_limit_with_413(client, make_user):
    user = await make_user()
    big = b"a" * (get_settings().max_upload_mb * 1024 * 1024 + 1)
    r = await _upload(client, user, "big.txt", big)
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "file_too_large"


async def test_small_pdf_reaches_ready(client, make_user):
    pymupdf = pytest.importorskip("pymupdf", exc_type=ImportError)
    pdf = pymupdf.open()
    for i in range(2):
        page = pdf.new_page()
        page.insert_text((72, 72), f"Page {i + 1}: transactions provide atomicity and isolation.")
    data = pdf.tobytes()
    user = await make_user()
    r = await _upload(client, user, "dbms.pdf", data, "application/pdf")
    assert r.status_code == 202, r.text
    doc = (await client.get(f"/api/documents/{r.json()['id']}", headers=user.headers)).json()
    assert doc["status"] == "ready" and doc["page_count"] == 2
    async with SessionFactory() as s:
        pages = {c.page for c in (await s.scalars(select(Chunk))).all()}
    assert pages == {1, 2}
    file_resp = await client.get(f"/api/documents/{doc['id']}/file", headers=user.headers)
    assert file_resp.status_code == 200
    assert file_resp.headers["content-type"] == "application/pdf"
    assert file_resp.headers["content-disposition"].startswith("inline")


async def test_docx_upload_reaches_ready(client, make_user):
    docx = pytest.importorskip("docx", exc_type=ImportError)
    d = docx.Document()
    d.add_paragraph("Normalization removes redundancy.")
    buf = io.BytesIO()
    d.save(buf)
    user = await make_user()
    r = await _upload(client, user, "n.docx", buf.getvalue(), "application/octet-stream")
    assert r.status_code == 202
    doc = (await client.get(f"/api/documents/{r.json()['id']}", headers=user.headers)).json()
    assert doc["status"] == "ready" and doc["page_count"] is None


async def test_isolation_document_file_chunk_delete(client, make_user):
    a, b = await make_user(), await make_user()
    doc = (await _upload(client, a)).json()
    async with SessionFactory() as s:
        chunk_id = (await s.scalars(select(Chunk.id))).first()
    base = f"/api/documents/{doc['id']}"
    for method, url in [
        ("get", base),
        ("get", f"{base}/file"),
        ("get", f"{base}/chunks/{chunk_id}"),
        ("delete", base),
    ]:
        r = await getattr(client, method)(url, headers=b.headers)
        assert r.status_code == 404, (method, url)
        assert r.json()["error"]["code"] == "not_found"
    assert (await client.get("/api/documents", headers=b.headers)).json() == {"items": []}
    # owner can still read everything
    ok = await client.get(f"{base}/chunks/{chunk_id}", headers=a.headers)
    assert ok.status_code == 200 and set(ok.json()) == {"id", "page", "content"}
    assert (await client.get(f"{base}/file", headers=a.headers)).status_code == 200
    # B cannot attach A's document to B's conversation
    conv = (await client.post("/api/conversations", headers=b.headers, json={})).json()
    r = await client.post(
        f"/api/conversations/{conv['id']}/documents",
        headers=b.headers,
        json={"document_id": doc["id"]},
    )
    assert r.status_code == 404


async def test_delete_removes_file_and_chunks(client, make_user):
    user = await make_user()
    doc = (await _upload(client, user)).json()
    async with SessionFactory() as s:
        stored = (await s.get(Document, uuid.UUID(doc["id"]))).stored_path
    path = Path(get_settings().upload_dir) / stored
    assert path.is_file()
    r = await client.delete(f"/api/documents/{doc['id']}", headers=user.headers)
    assert r.status_code == 204
    assert not path.exists()
    async with SessionFactory() as s:
        assert (await s.scalars(select(Chunk))).first() is None


async def test_delete_keeps_file_when_commit_fails(client, make_user, monkeypatch):
    from sqlalchemy.ext.asyncio import AsyncSession

    user = await make_user()
    doc = (await _upload(client, user)).json()
    async with SessionFactory() as s:
        stored = (await s.get(Document, uuid.UUID(doc["id"]))).stored_path
    path = Path(get_settings().upload_dir) / stored

    async def failing_commit(self):
        raise RuntimeError("commit failed")

    with monkeypatch.context() as m:
        m.setattr(AsyncSession, "commit", failing_commit)
        r = await client.delete(f"/api/documents/{doc['id']}", headers=user.headers)
    assert r.status_code == 500
    assert path.is_file()  # the file is only removed after a successful commit
    got = await client.get(f"/api/documents/{doc['id']}", headers=user.headers)
    assert got.status_code == 200


async def test_ingestion_timeout_marks_failed(client, make_user, monkeypatch):
    import asyncio

    async def slow(texts):
        await asyncio.sleep(5)

    monkeypatch.setattr(ingestion, "INGEST_TIMEOUT", 0.2)
    monkeypatch.setattr(ingestion, "embed_texts", slow)
    user = await make_user()
    doc = (await _upload(client, user)).json()
    got = (await client.get(f"/api/documents/{doc['id']}", headers=user.headers)).json()
    assert got["status"] == "failed" and got["error"] == "Processing timed out"


async def test_upload_requires_auth_before_body_is_read(client, make_user):
    big = b"x" * (3 * 1024 * 1024)
    files = {"file": ("big.txt", io.BytesIO(big), "text/plain")}
    r = await client.post("/api/documents", files=files)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"
    r = await client.post(
        "/api/documents", files=files, headers={"Authorization": "Bearer not-a-jwt"}
    )
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_token"
    # same shape and CORS headers as every other error
    origin = get_settings().cors_origin_list[0]
    r = await client.post("/api/documents", files=files, headers={"Origin": origin})
    assert r.status_code == 401 and r.headers["access-control-allow-origin"] == origin
    assert set(r.json()) == {"error"}


async def test_upload_413_by_content_length_with_cors(client, make_user):
    user = await make_user()
    origin = get_settings().cors_origin_list[0]
    big = b"x" * (3 * 1024 * 1024)  # MAX_UPLOAD_MB is 1 in tests; guard allows limit + 1 MB
    r = await client.post(
        "/api/documents",
        headers={**user.headers, "Origin": origin},
        files={"file": ("big.txt", io.BytesIO(big), "text/plain")},
    )
    assert r.status_code == 413
    assert r.json() == {
        "error": {"code": "file_too_large", "message": "File exceeds the 1 MB upload limit"}
    }
    assert r.headers["access-control-allow-origin"] == origin


async def test_upload_413_for_chunked_body_without_content_length(client, make_user):
    user = await make_user()
    boundary = "xxBOUNDARYxx"
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n'
        "Content-Type: text/plain\r\n\r\n"
    ).encode()

    async def body():
        yield head
        for _ in range(40):  # 40 x 64 KiB = 2.5 MiB > 1 MB limit + 1 MB slack
            yield b"y" * 65536
        yield f"\r\n--{boundary}--\r\n".encode()

    r = await client.post(
        "/api/documents",
        headers={**user.headers, "Content-Type": f"multipart/form-data; boundary={boundary}"},
        content=body(),
    )
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "file_too_large"


async def test_guard_aborts_stream_past_limit():
    from app.core.errors import FileTooLargeError
    from app.core.middleware import UploadGuardMiddleware

    consumed = 0

    async def inner(scope, receive, send):
        nonlocal consumed
        while True:
            msg = await receive()
            consumed += len(msg.get("body", b""))
            if not msg.get("more_body"):
                return

    chunks = [{"type": "http.request", "body": b"z" * 65536, "more_body": True}] * 100

    async def receive():
        return chunks.pop(0)

    async def send(message):
        pass

    from app.core.security import create_access_token

    token = create_access_token(uuid.uuid4())
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/documents",
        "headers": [(b"authorization", f"Bearer {token}".encode())],
    }
    with pytest.raises(FileTooLargeError):
        await UploadGuardMiddleware(inner)(scope, receive, send)
    assert consumed <= 2 * 1024 * 1024 + 65536  # stopped right after crossing the limit


async def test_ingestion_failure_marks_failed(client, make_user, monkeypatch):
    async def boom(texts):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(ingestion, "embed_texts", boom)
    user = await make_user()
    doc = (await _upload(client, user)).json()
    got = (await client.get(f"/api/documents/{doc['id']}", headers=user.headers)).json()
    assert got["status"] == "failed"
    assert "secret" not in got["error"]


async def test_cleanup_marks_stale_processing_failed(make_user, make_document):
    user = await make_user()
    old = await make_document(user.id, status=DocumentStatus.processing)
    fresh = await make_document(user.id, status=DocumentStatus.processing)
    async with SessionFactory() as s:
        await s.execute(
            text("UPDATE documents SET created_at = now() - interval '11 minutes' WHERE id = :i"),
            {"i": old.id},
        )
        await s.commit()
    assert await ingestion.cleanup_stale_processing() == 1
    async with SessionFactory() as s:
        assert (await s.get(Document, old.id)).status == DocumentStatus.failed
        assert (await s.get(Document, fresh.id)).status == DocumentStatus.processing


def test_clean_pages_drops_repeated_headers_and_joins_hyphens():
    pages = [
        (i, f"ACME Corp Confidential\nBody {'xyz' * i} with inter-\nnational text\nPage {i}")
        for i in range(1, 5)
    ]
    out = ingestion.clean_pages(pages, strip_repeats=True)
    assert "ACME" not in out[0][1] and "Page 1" not in out[0][1]
    assert "international" in out[0][1]


def test_split_keeps_page_numbers():
    chunks = ingestion.split_pages([(1, "alpha. " * 400), (2, "beta"), (3, "")])
    assert {p for p, _ in chunks} == {1, 2}
    assert all(len(t) <= 1000 for _, t in chunks)


async def test_embed_retries_429_then_succeeds(monkeypatch):
    attempts = {"n": 0}
    sleeps = []

    class Flaky:
        async def aembed_documents(self, texts, **_):
            attempts["n"] += 1
            if attempts["n"] < 3:
                raise RuntimeError("429 RESOURCE_EXHAUSTED")
            return [[0.0] * 768 for _ in texts]

    async def fake_sleep(s):
        sleeps.append(s)

    monkeypatch.setattr(ingestion.llm, "get_embeddings", lambda: Flaky())
    monkeypatch.setattr(ingestion, "_sleep", fake_sleep)
    vecs = await ingestion.embed_texts(["a"] * 70)  # 2 batches
    assert len(vecs) == 70 and sleeps[:2] == [1, 2]
