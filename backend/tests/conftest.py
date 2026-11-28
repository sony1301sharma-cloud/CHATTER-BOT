"""Test fixtures.

- Settings are pointed at the `chatter_test` database BEFORE the app is imported.
- A session-scoped sync fixture runs Alembic (downgrade base -> upgrade head) once.
- An autouse fixture truncates all tables after every test.
- `client` is an httpx.AsyncClient bound to the ASGI app (no network).
- `auth_client` / `make_user` register users and return Authorization headers.

Later phases: monkeypatch the LLM / embeddings / news factories; never hit the network.
"""

import os
import tempfile
import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url

from alembic import command
from app.config import Settings

_base_url = Settings().database_url
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or make_url(_base_url).set(
    database="chatter_test"
).render_as_string(hide_password=False)
assert make_url(TEST_DATABASE_URL).database == "chatter_test", "tests must use chatter_test"

os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ["APP_ENV"] = "test"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="chatter-test-uploads-")
os.environ["MAX_UPLOAD_MB"] = "1"
os.environ.setdefault("JWT_SECRET", "test-secret-test-secret-test-secret-test-secret-0000")

from httpx import ASGITransport, AsyncClient  # noqa: E402

from app.db import SessionFactory, engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Document, DocumentStatus, Message, MessageRole  # noqa: E402
from tests.fakes import FakeChat, FakeEmbeddings  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parent.parent
TABLES = "users, refresh_tokens, conversations, messages, documents, conversation_documents, chunks"


@pytest.fixture(scope="session", autouse=True)
def _migrated_db() -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
async def _clean_db() -> AsyncIterator[None]:
    yield
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))


@pytest.fixture(autouse=True)
def _fake_embeddings(monkeypatch) -> None:
    """No network: embeddings are a deterministic bag-of-words hash."""
    from app.services import llm

    monkeypatch.setattr(llm, "get_embeddings", lambda: FakeEmbeddings())


@pytest.fixture
def fake_chat(monkeypatch):
    """Install a scripted fake Gemini chat model; returns the FakeChat to script."""
    from app.services import llm

    chat = FakeChat()
    monkeypatch.setattr(llm, "build_chat_model", lambda name: chat)
    return chat


@pytest.fixture(scope="session")
def app():
    return create_app()


@pytest.fixture
async def client(app) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


class TestUser:
    __test__ = False

    def __init__(self, id: str, email: str, token: str) -> None:
        self.id = id
        self.email = email
        self.token = token

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


@pytest.fixture
def make_user(app):
    """Factory: `user = await make_user("a@example.com")` -> TestUser with .headers."""

    async def _make(email: str | None = None, password: str = "password1") -> TestUser:
        email = email or f"u{uuid.uuid4().hex[:8]}@example.com"
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            r = await c.post(
                "/api/auth/register",
                json={"email": email, "password": password, "display_name": "Test User"},
            )
        assert r.status_code == 201, r.text
        body = r.json()
        return TestUser(body["user"]["id"], email, body["access_token"])

    return _make


@pytest.fixture
def make_document():
    """Insert a Document row directly (no upload pipeline)."""

    async def _make(user_id: str, filename: str = "notes.pdf", status=DocumentStatus.ready):
        async with SessionFactory() as s:
            doc = Document(
                user_id=uuid.UUID(user_id),
                filename=filename,
                stored_path=f"{user_id}/{uuid.uuid4()}.pdf",
                mime_type="application/pdf",
                size_bytes=123,
                page_count=3,
                status=status,
            )
            s.add(doc)
            await s.commit()
            await s.refresh(doc)
            return doc

    return _make


@pytest.fixture
def make_message():
    """Insert a Message row directly."""

    async def _make(conversation_id: str, role: str = "user", content: str = "hi", **kw):
        async with SessionFactory() as s:
            msg = Message(
                conversation_id=uuid.UUID(conversation_id),
                role=MessageRole(role),
                content=content,
                **kw,
            )
            s.add(msg)
            await s.commit()
            await s.refresh(msg)
            return msg

    return _make
