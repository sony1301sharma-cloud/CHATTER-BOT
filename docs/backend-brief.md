# Chatter — Backend brief (FastAPI + LangChain + PostgreSQL)

This is the authoritative spec for the backend. The API contract in §6 is shared with the frontend and must be implemented exactly.

## 0. Environment notes (from the orchestrator)

- OS: Windows 11. Shell for agents: Git Bash / PowerShell. Repo root: `D:\MINOR PROJECT\Chatter-Suhana` (path has a space — always quote it).
- Use **Python 3.13** for the venv: `py -3.13 -m venv backend/.venv`. Activate with `backend/.venv/Scripts/activate` (bash) or call `backend/.venv/Scripts/python.exe` directly.
- Docker Desktop is installed. Postgres runs from `docker-compose.yml` (`pgvector/pgvector:pg16`). Host port 5432. The compose Postgres must also create a `chatter_test` database (use an init script mounted in `/docker-entrypoint-initdb.d/`).
- No real `GOOGLE_API_KEY` is required for tests; tests mock Gemini and news HTTP.
- Do not commit; the orchestrator handles git.
- Windows asyncio: if psycopg/asyncpg needs it, set `asyncio.WindowsSelectorEventLoopPolicy` only where required (tests/alembic); asyncpg works with the default Proactor loop.

---

## 1. Product summary

Chatter is a ChatGPT-style assistant with three capabilities:

1. **General chat** with Google Gemini, streamed token by token over **Server-Sent Events (SSE)**.
2. **Live news** fetched from the **Google News RSS feed** when the user asks about current events.
3. **Document Q&A (RAG)**: users upload PDF / DOCX / TXT / MD files to a conversation; the assistant answers from them and **returns citations** (document name, page number, snippet) for every claim. News answers also return citations (headline, source, link).

The model decides which tool to use via **function/tool calling** (no regex intent detection).

Users sign up and log in with **email + password only** (no Google/OAuth/SSO). All data is stored in **PostgreSQL**; vectors live in Postgres too via **pgvector**.

## 2. Tech stack (use exactly these)

| Area | Choice |
|---|---|
| Language | Python 3.11+ |
| Web framework | FastAPI, Uvicorn |
| Streaming | `sse-starlette` (`EventSourceResponse`) |
| DB | PostgreSQL 16 with `pgvector` extension |
| ORM / migrations | SQLAlchemy 2.x (async) + `asyncpg`, Alembic |
| Vector column | `pgvector` Python package (`pgvector.sqlalchemy.Vector`) |
| LLM framework | LangChain: `langchain-core`, `langchain-google-genai`, `langchain-text-splitters`, `langchain-community` (loaders only) |
| LLM | Gemini via `ChatGoogleGenerativeAI` |
| Embeddings | `GoogleGenerativeAIEmbeddings` |
| Document parsing | PyMuPDF (PDF, page-aware), `python-docx` (DOCX), plain read (TXT/MD) |
| News | `httpx` (async) + `feedparser` |
| Auth | `pyjwt`, `bcrypt` (directly, not passlib), `email-validator` |
| Rate limiting | `slowapi` |
| Config | `pydantic-settings` |
| Tests | `pytest`, `pytest-asyncio`, `httpx.AsyncClient` |
| Lint/format | `ruff` |
| Dev infra | `docker-compose.yml` with `pgvector/pgvector:pg16` |

**Model names:** do not hardcode. Read `GEMINI_CHAT_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_EMBEDDING_MODEL` from env. Gemini 1.5 models are retired — use current Gemini Flash (primary) and Flash-Lite (fallback) model IDs and the current Gemini embedding model; check Google's AI docs for exact IDs and put them in `.env.example`.

**LangChain versions change fast.** Check the installed versions and use their current, non-deprecated APIs. Do **not** use `AgentExecutor` or `initialize_agent`. Implement the agent loop yourself with `llm.bind_tools(...)` + `astream(...)` (spec in §7) so we fully control the SSE events and citations.

## 3. Repository layout

```
backend/
├─ app/
│  ├─ main.py                 # create_app(): CORS, routers, exception handlers, limiter
│  ├─ config.py               # Settings (pydantic-settings)
│  ├─ db.py                   # async engine, async_sessionmaker, get_session dependency
│  ├─ models/                 # SQLAlchemy models, one file per table group
│  ├─ schemas/                # Pydantic request/response models
│  ├─ api/
│  │  ├─ deps.py              # get_current_user, pagination helpers
│  │  ├─ auth.py
│  │  ├─ conversations.py
│  │  ├─ chat.py              # SSE endpoint
│  │  ├─ documents.py
│  │  ├─ messages.py          # feedback
│  │  └─ health.py
│  ├─ core/
│  │  ├─ security.py          # hashing, JWT create/verify, refresh-token rotation
│  │  ├─ errors.py            # AppError + handlers → uniform error JSON
│  │  └─ logging.py
│  ├─ services/
│  │  ├─ llm.py               # chat model factory with fallback, embeddings factory
│  │  ├─ agent.py             # tool-calling loop → async generator of SSE events
│  │  ├─ citations.py         # per-turn source registry, [n] parsing
│  │  ├─ memory.py            # history window + rolling summary, auto-title
│  │  ├─ ingestion.py         # parse → split → embed → store, status updates
│  │  ├─ retriever.py         # hybrid search (pgvector + Postgres FTS) + RRF
│  │  └─ storage.py           # save/read/delete uploaded files on disk
│  ├─ tools/
│  │  ├─ search_documents.py
│  │  ├─ news.py
│  │  └─ datetime_tool.py
│  └─ prompts/
│     ├─ system.md
│     └─ title.md
├─ alembic/ + alembic.ini
├─ tests/
├─ storage/uploads/           # gitignored
├─ pyproject.toml (or requirements.txt + requirements-dev.txt)
├─ .env.example
├─ Dockerfile
└─ README.md
docker-compose.yml             # postgres(pgvector) + backend
```

Routers only validate input and call services. All business logic lives in `services/`.

## 4. Configuration (`.env.example`)

```
DATABASE_URL=postgresql+asyncpg://chatter:chatter@localhost:5432/chatter
JWT_SECRET=change-me-to-64-random-chars
ACCESS_TOKEN_MINUTES=15
REFRESH_TOKEN_DAYS=7
GOOGLE_API_KEY=
GEMINI_CHAT_MODEL=
GEMINI_FALLBACK_MODEL=
GEMINI_EMBEDDING_MODEL=
EMBEDDING_DIM=768
CORS_ORIGINS=http://localhost:5173
UPLOAD_DIR=./storage/uploads
MAX_UPLOAD_MB=20
RAG_TOP_K=5
RAG_MIN_SIMILARITY=0.35
NEWS_REGION=IN
NEWS_LANG=en
```

`EMBEDDING_DIM=768`: request embeddings with `output_dimensionality=768` (pgvector HNSW indexes support at most 2000 dimensions; the Gemini embedding model's default is larger). The `vector(768)` column must use the same value.

## 5. Database schema (Alembic migration #1 must `CREATE EXTENSION IF NOT EXISTS vector`)

All PKs are UUID (`gen_random_uuid()`), all timestamps `timestamptz` with server defaults.

| Table | Columns | Notes |
|---|---|---|
| `users` | id, email (citext or lower-cased unique), password_hash, display_name, created_at, last_login_at | |
| `refresh_tokens` | id, user_id FK, token_hash (sha256), expires_at, revoked_at, created_at, user_agent | Rotation: each refresh revokes the old row and inserts a new one. Reuse of a revoked token revokes all of that user's tokens. |
| `conversations` | id, user_id FK, title, summary (text, nullable), created_at, updated_at | index (user_id, updated_at desc) |
| `messages` | id, conversation_id FK cascade, role enum(user, assistant), content text, status enum(complete, stopped, error), citations jsonb default '[]', tool_calls jsonb default '[]', model, input_tokens, output_tokens, latency_ms, feedback smallint (-1/0/1) default 0, created_at | index (conversation_id, created_at) |
| `documents` | id, user_id FK, filename (original, display only), stored_path, mime_type, size_bytes, page_count, status enum(processing, ready, failed), error text, created_at | |
| `conversation_documents` | conversation_id FK cascade, document_id FK cascade, PK(both) | Which docs a chat may search |
| `chunks` | id, document_id FK cascade, user_id (denormalized for filtering), chunk_index, page (int, nullable for non-paged docs), content text, embedding vector(768), tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED, metadata jsonb | HNSW index on embedding (`vector_cosine_ops`), GIN index on tsv, btree on document_id |

## 6. API contract (shared with the frontend — implement exactly)

Base path `/api`. JSON everywhere except uploads and SSE. Every route except register/login/refresh/health requires `Authorization: Bearer <access_token>`. Every query must be scoped to the current user; accessing another user's resource returns **404** (not 403).

**Error format (all errors):** `{"error": {"code": "string_snake_case", "message": "Human readable"}}`. Validation errors use code `validation_error` and include `"fields": {...}`.

### Auth
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/auth/register` | `{email, password, display_name}` | 201 `{access_token, user}` + sets refresh cookie |
| POST | `/api/auth/login` | `{email, password}` | 200 `{access_token, user}` + sets refresh cookie |
| POST | `/api/auth/refresh` | — (reads cookie) | 200 `{access_token, user}` + rotates cookie |
| POST | `/api/auth/logout` | — | 204, revokes refresh token, clears cookie |
| GET | `/api/auth/me` | — | `{user}` |

- Password rules: min 8 chars, at least one letter and one digit. Hash with bcrypt (cost 12).
- Refresh cookie: name `chatter_refresh`, `HttpOnly`, `SameSite=Lax`, `Secure` when not in dev, `Path=/api/auth`.
- Access token: JWT HS256, `sub`=user id, `exp`=15 min, `type`="access".
- Login errors always say `invalid_credentials` (never reveal whether the email exists). Rate-limit login and register to 5/min per IP.
- `user` object: `{id, email, display_name, created_at}`.

### Conversations
| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/conversations` | `?limit=30&cursor=<iso updated_at>` | `{items:[{id,title,updated_at}], next_cursor}` newest first |
| POST | `/api/conversations` | `{title?}` | 201 conversation |
| GET | `/api/conversations/{id}` | — | `{id,title,created_at,updated_at,documents:[Document], messages:[Message]}` |
| PATCH | `/api/conversations/{id}` | `{title}` | conversation |
| DELETE | `/api/conversations/{id}` | — | 204 (also deletes messages; documents stay in the user's library) |
| POST | `/api/conversations/{id}/documents` | `{document_id}` | 204 attach |
| DELETE | `/api/conversations/{id}/documents/{document_id}` | — | 204 detach |

`Message` = `{id, role, content, status, citations:[Citation], tool_calls:[{name, input, summary}], feedback, created_at}`

`Citation` =
```json
{
  "n": 1,
  "type": "document",           // or "web"
  "document_id": "uuid|null",
  "chunk_id": "uuid|null",
  "filename": "dbms_notes.pdf|null",
  "page": 7,
  "snippet": "≤ 300 chars of the source text",
  "title": "headline|null",
  "url": "https://...|null",
  "source": "The Hindu|null",
  "published_at": "iso|null"
}
```

### Documents
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/documents` | multipart: `file`, optional `conversation_id` | 202 `Document` with `status:"processing"`; if `conversation_id` given, attach it |
| GET | `/api/documents` | — | `{items:[Document]}` |
| GET | `/api/documents/{id}` | — | `Document` (frontend polls this every 2 s while processing) |
| GET | `/api/documents/{id}/file` | — | the original file (`FileResponse`, correct content-type, `Content-Disposition: inline`) |
| GET | `/api/documents/{id}/chunks/{chunk_id}` | — | `{id, page, content}` for the source viewer |
| DELETE | `/api/documents/{id}` | — | 204, removes file, chunks, links |

`Document` = `{id, filename, mime_type, size_bytes, page_count, status, error, created_at}`

Upload validation: allowed extensions `.pdf .docx .txt .md`; check MIME and magic bytes (`%PDF` for PDF, ZIP header for DOCX); reject > `MAX_UPLOAD_MB` with 413; store as `{UPLOAD_DIR}/{user_id}/{uuid}{ext}` (never use the user's filename on disk).

### Chat (SSE)
`POST /api/chat/stream` body: `{conversation_id?: uuid, content: string (1–8000 chars)}`

If `conversation_id` is missing, create a new conversation first. Response: `text/event-stream`. Events, in this order:

| event | data (JSON) | When |
|---|---|---|
| `meta` | `{conversation_id, user_message_id, assistant_message_id}` | First event, always |
| `tool_start` | `{id, name, input}` | Model calls a tool |
| `tool_end` | `{id, name, summary, source_count}` | Tool finished (summary like `"5 passages from 2 documents"` / `"6 headlines"`) |
| `token` | `{delta}` | Each text chunk of the answer |
| `citations` | `{items:[Citation]}` | After the answer text finishes; only sources actually cited as `[n]`, renumbered 1..k in order of first appearance, and the answer text's markers rewritten to match |
| `title` | `{conversation_id, title}` | Only on the first exchange of a conversation, after auto-titling |
| `done` | `{assistant_message_id, final_content, model, latency_ms, input_tokens, output_tokens, status}` | Last event |
| `error` | `{code, message}` | On failure (then the stream ends) |

- Send an SSE comment ping every 15 s (`sse-starlette` `ping=15`).
- **Stop generation:** the client aborts the fetch. Detect disconnect (`await request.is_disconnected()` between chunks), stop the LLM stream, and save the partial assistant message with `status:"stopped"`.
- The user message is saved before streaming starts; the assistant message row is created up front (so its id can go in `meta`) and updated at the end.
- Because renumbering happens at the end, the `content` saved in the DB is the final, renumbered text. Also return that final text in `done` as `final_content`, so the client can replace what it streamed.

### Messages
| POST | `/api/messages/{id}/feedback` | `{value: -1 | 0 | 1}` | 204 |

### Health
| GET | `/api/health` | — | `{status:"ok", db:"ok", version, model}` (`model` = `GEMINI_CHAT_MODEL`, shown in the sidebar footer) |

## 7. Agent loop (`services/agent.py`)

```
async def run_turn(user, conversation, user_text, request) -> AsyncIterator[ServerSentEvent]:
    registry = SourceRegistry()                     # numbers sources 1..N across all tool calls this turn
    tools = [news_tool, datetime_tool]
    if conversation has ready documents: tools.insert(0, search_documents_tool)   # bound to user + conversation + registry
    llm = chat_model().bind_tools(tools)            # primary.with_fallbacks([fallback])
    messages = [SystemMessage(system_prompt(has_docs=...)), *memory.history(conversation), HumanMessage(user_text)]

    for round in range(4):                           # max 4 tool rounds
        gathered = None
        async for chunk in llm.astream(messages):
            if await request.is_disconnected(): -> save partial as stopped, return
            if chunk.content (text): yield token event, append to answer
            gathered = chunk if gathered is None else gathered + chunk   # accumulates tool_call_chunks
        if not gathered.tool_calls: break
        messages.append(gathered)                    # AIMessage with tool_calls
        for call in gathered.tool_calls:
            yield tool_start
            result = await TOOLS[call["name"]].ainvoke(call["args"])   # tools register sources in registry
            yield tool_end
            messages.append(ToolMessage(content=result, tool_call_id=call["id"]))

    final_text, citations = registry.finalize(answer)   # parse [n], keep cited only, renumber
    yield citations, then title (first turn), then done
```

- If a round produced text **and** tool calls, keep the text (some models think aloud first).
- Wrap the whole thing in try/except: on any exception, save `status:"error"`, yield `error` event with a safe message (log the real one).
- Model fallback: `ChatGoogleGenerativeAI(model=primary, max_retries=1, timeout=30).with_fallbacks([fallback model])`. Record which model actually answered (`model` field). If `with_fallbacks` hides that, track it via a callback or by catching the primary failure yourself.
- Token usage: read `usage_metadata` from the accumulated chunks; store input/output tokens.

## 8. Tools

All tools are LangChain `@tool` / `StructuredTool` with clear docstrings (the model chooses tools based on the docstrings) and Pydantic arg schemas.

**`search_documents(query: str)`** — "Search the user's uploaded documents attached to this conversation. Use for any question that may be answered by those documents."
- Calls `retriever.hybrid_search(user_id, document_ids, query)`.
- Registers each returned chunk in the `SourceRegistry` (dedupe by chunk_id) and returns text to the model in this exact shape:
  ```
  [3] (dbms_notes.pdf, page 7)
  <chunk text>

  [4] (dbms_notes.pdf, page 9)
  <chunk text>
  ```
- If nothing passes the similarity threshold, return: `NO_RELEVANT_CONTENT: The attached documents do not contain information about this.`

**`get_news(query: str, max_results: int = 6)`** — "Get the latest news headlines from Google News. Use for current events, recent news, or anything time-sensitive."
- URL: `https://news.google.com/rss/search?q={urlencoded query}&hl={NEWS_LANG}-{NEWS_REGION}&gl={NEWS_REGION}&ceid={NEWS_REGION}:{NEWS_LANG}`; for an empty or "top news" query use `https://news.google.com/rss?hl=...&gl=...&ceid=...`.
- `httpx.AsyncClient(timeout=10)`, parse with `feedparser`. For each item: title (strip the trailing " - Source"), source name, link, published (ISO). Register each as a `web` source in the registry and return numbered lines like `[5] <title> — <source>, <published date>`.
- Cache results per query for 5 minutes in memory.

**`get_current_datetime(timezone: str = "Asia/Kolkata")`** — returns the formatted current date/time (uses `zoneinfo`).

## 9. RAG ingestion (`services/ingestion.py`)

Triggered with FastAPI `BackgroundTasks` after the upload response; it opens its **own** DB session.

1. Parse:
   - PDF: PyMuPDF page by page → list of `(page_number, text)`. If a page has fewer than 20 characters of text, render it at 150 DPI and send the image to Gemini with the instruction "Transcribe all text on this page exactly" (OCR fallback for scanned pages).
   - DOCX: paragraphs joined; page = null.
   - TXT/MD: whole text; page = null.
2. Clean: normalise whitespace, join hyphenated line breaks, drop lines that repeat on more than 60% of PDF pages (headers/footers).
3. Split with `RecursiveCharacterTextSplitter` (`chunk_size=1000`, `chunk_overlap=150` characters, separators `["\n\n", "\n", ". ", " "]`), per page, so every chunk keeps its page number.
4. Embed in batches of 64 with `task_type="retrieval_document"`; retry 429s with exponential backoff (max 5 tries).
5. Bulk insert chunks. Set `documents.status="ready"` and `page_count`.
6. On any exception: `status="failed"`, `error` = short message. Never leave a document stuck in `processing`; on app startup, mark any `processing` documents older than 10 minutes as `failed`.

## 10. Hybrid retrieval (`services/retriever.py`)

`hybrid_search(user_id, document_ids, query, k=RAG_TOP_K)`:
1. Embed the query with `task_type="retrieval_query"`.
2. Vector search: top 20 by `embedding <=> :qvec` (cosine distance) filtered by `user_id` and `document_id = ANY(:ids)`; similarity = `1 - distance`.
3. Keyword search: top 20 by `ts_rank_cd(tsv, websearch_to_tsquery('english', :q))` with the same filters.
4. Merge with Reciprocal Rank Fusion: `score = Σ 1/(60 + rank)`; take top k.
5. Guardrail: if the best **vector** similarity < `RAG_MIN_SIMILARITY` **and** keyword search returned nothing, return an empty list.
6. Return `[{chunk_id, document_id, filename, page, content, similarity}]`.

Also expose it as a LangChain `BaseRetriever` subclass (`HybridPgRetriever`) so it is reusable; the tool calls it.

**Follow-up rewriting:** before searching, if the conversation has prior messages, ask the fallback (cheaper) model to rewrite the query into a standalone question using the last 4 messages. Skip this for the first message.

## 11. Prompts

`prompts/system.md` (fill `{today}`, `{has_documents}`):
```
You are Chatter, a helpful assistant. Today is {today}.
- For questions about the user's attached documents, call search_documents. Answer ONLY from the returned sources and cite every claim with its number, like [1] or [2][3]. If the tool returns NO_RELEVANT_CONTENT, say you couldn't find it in the documents; do not guess.
- For current events or news, call get_news and cite headlines the same way.
- For general knowledge questions, answer directly without citations.
- Use Markdown: short paragraphs, bullet lists, tables when useful, fenced code blocks with a language tag.
- Never invent citation numbers that were not given to you by a tool.
Attached documents available: {has_documents}
```

`prompts/title.md`: "Write a 3–6 word title for a chat that starts with this message. No quotes, no punctuation at the end." Use the fallback model; run it concurrently with the answer, and emit `title` when both are done.

## 12. Memory (`services/memory.py`)

- History sent to the model: the conversation `summary` (if any) as a system note + the last 12 messages (`complete` or `stopped` only).
- When a conversation passes 24 messages, after the turn finishes, summarise everything older than the last 12 into `conversations.summary` (fallback model, ≤ 200 words), then keep it updated incrementally.

## 13. Cross-cutting requirements

- Uniform error JSON (§6) via exception handlers, including 404, 422 and 500 (500 → `internal_error`, no stack trace leaked).
- CORS from `CORS_ORIGINS`, `allow_credentials=True` (needed for the refresh cookie).
- Structured logging (JSON in prod, pretty in dev) with request id; log every LLM call's model, latency and tokens.
- Bump `conversations.updated_at` on every new message.
- Type hints everywhere; `ruff check` and `ruff format` clean.
- No secrets in code or logs.

## 14. Tests (must pass)

Use a separate test database (`chatter_test`) created by the docker-compose Postgres; run migrations in a session fixture. Mock Gemini (chat + embeddings) and the news HTTP call — tests must not hit the network.

- Auth: register → login → me; wrong password → `invalid_credentials`; refresh rotation; reuse of a revoked refresh token revokes all; logout.
- Isolation: user B gets 404 for user A's conversation, document, file and chunk.
- Upload: rejects `.exe` renamed to `.pdf` (magic bytes), rejects > limit, accepts a small PDF and reaches `ready` (with mocked embeddings).
- Retriever: RRF ordering on a fixture set; guardrail returns empty for an unrelated query.
- Citations: `SourceRegistry.finalize` keeps only cited sources, renumbers in order of first appearance, and rewrites `[3][7]` → `[1][2]`; ignores numbers that were never registered.
- SSE: with a fake LLM that calls `search_documents` then answers, the stream emits `meta → tool_start → tool_end → token… → citations → title → done`, and the DB message has the final content and citations.
- News tool: parses a saved RSS fixture correctly.

## 15. Build phases

1. Scaffold, config, docker-compose, DB models, Alembic migration, health route, error handling.
2. Auth (register/login/refresh/logout/me) + tests.
3. Conversations + messages CRUD + tests.
4. LLM factory, agent loop with `get_news` + `get_current_datetime`, SSE endpoint, auto-title, memory + tests.
5. Documents: upload, storage, ingestion, retriever, `search_documents`, citations + tests.
6. Hardening: rate limits, startup cleanup, logging, README (setup, env, run, test, API table), sample `curl` for the SSE stream.

## 16. Definition of done

- `docker compose up -d db && alembic upgrade head && uvicorn app.main:app --reload` works from a fresh clone following the README.
- All tests pass; `ruff check` is clean.
- Uploading a PDF and asking about it streams a cited answer whose `[n]` markers match the `citations` event, with correct page numbers.
- Asking "latest news on ISRO" calls `get_news` and returns cited headlines with links.
- Stopping mid-answer saves a `stopped` message.
