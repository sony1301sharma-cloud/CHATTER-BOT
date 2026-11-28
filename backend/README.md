# Chatter backend

FastAPI + LangChain (Gemini) + PostgreSQL/pgvector. Spec: `docs/backend-brief.md` (the API contract
in section 6 is shared with the frontend).

## Setup

```bash
# from the repo root: start Postgres (pgvector). Creates `chatter` and `chatter_test`.
docker compose up -d db
# if host port 5432 is already taken by another container, use another one:
DB_HOST_PORT=5433 docker compose up -d db      # PowerShell: $env:DB_HOST_PORT=5433; docker compose up -d db

cd backend
py -3.13 -m venv .venv
.venv/Scripts/pip install -e ".[dev]"          # Linux/macOS: .venv/bin/pip
cp .env.example .env                           # set GOOGLE_API_KEY, JWT_SECRET, DATABASE_URL port
alembic upgrade head
uvicorn app.main:app --reload                  # http://localhost:8000/api/health
```

If you used `DB_HOST_PORT=5433`, `DATABASE_URL` in `backend/.env` must use port 5433
(`postgresql+asyncpg://chatter:chatter@localhost:5433/chatter`). Inside the compose network the
backend reaches the database as `db:5432`.

## Environment (`.env`)

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql+asyncpg://chatter:chatter@localhost:5432/chatter` | asyncpg driver |
| `JWT_SECRET` | placeholder | set 64 random chars; never commit. With `APP_ENV` other than `dev`/`test` (e.g. `docker compose up` runs the backend as `prod`) the app refuses to start if this is the `.env.example` placeholder or shorter than 32 chars. Generate one: `openssl rand -hex 32` |
| `ACCESS_TOKEN_MINUTES` / `REFRESH_TOKEN_DAYS` | 15 / 7 | |
| `GOOGLE_API_KEY` | empty | Gemini API key (not needed for tests) |
| `GEMINI_CHAT_MODEL` | `gemini-3.8-flash` | primary chat model (stable) |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | fallback, titles, query rewriting, summaries |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | requested with `output_dimensionality=EMBEDDING_DIM` |
| `EMBEDDING_DIM` | 768 | must match the `vector(768)` column |
| `CORS_ORIGINS` | `http://localhost:5173` | comma separated |
| `UPLOAD_DIR` / `MAX_UPLOAD_MB` | `./storage/uploads` / 20 | files saved as `{UPLOAD_DIR}/{user_id}/{uuid}{ext}` |
| `RAG_TOP_K` / `RAG_MIN_SIMILARITY` | 5 / 0.35 | |
| `NEWS_REGION` / `NEWS_LANG` | `IN` / `en` | Google News RSS locale |
| `APP_ENV` | `dev` | `prod` = JSON logs and `Secure` cookies |
| `RATE_LIMIT_ENABLED` | `true` | login/register 5/min, chat 30/min, upload 20/min (per IP) |

Model IDs were checked against Google's Gemini API models page (ai.google.dev/gemini-api/docs/models,
redirects to aistudio.google.com/docs/models). `gemini-2.5-flash` is deprecated there.

## Tests

Tests use the `chatter_test` database (migrated automatically) and never touch the network
(Gemini chat/embeddings and the news HTTP call are faked).

Full suite, in Docker (Linux; PyMuPDF and python-docx work there). This is the reference run:

```bash
DB_HOST_PORT=5433 docker compose --profile test run --rm backend-test
```

The `backend-test` service mounts `./backend`, talks to `db:5432` and uses `chatter_test`
(`TEST_DATABASE_URL` is honoured by `tests/conftest.py`).

On the host: `cd backend && .venv/Scripts/python -m pytest` (DB on the host port from `.env`). Tests
that need PyMuPDF / python-docx are skipped automatically if those native libraries cannot be
imported (for example when Windows Application Control blocks their DLLs). Both libraries are imported
lazily, so the app itself still starts.

Lint: `ruff check . && ruff format --check .`

## API

All routes are under `/api`; errors are `{"error": {"code", "message"}}`. Every route except
register/login/refresh/health needs `Authorization: Bearer <access_token>`.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | refresh token in an HttpOnly cookie |
| GET | `/auth/me` | |
| GET / POST | `/conversations` | cursor pagination, newest first |
| GET / PATCH / DELETE | `/conversations/{id}` | |
| POST / DELETE | `/conversations/{id}/documents[/{document_id}]` | attach / detach |
| POST | `/documents` | multipart `file` (+ `conversation_id`); 202, ingestion runs in background |
| GET | `/documents`, `/documents/{id}` | poll `status` (`processing`, `ready`, `failed`) |
| GET | `/documents/{id}/file` | original file, inline |
| GET | `/documents/{id}/chunks/{chunk_id}` | `{id, page, content}` for the source viewer |
| DELETE | `/documents/{id}` | removes file, chunks, links |
| POST | `/chat/stream` | SSE, see below |
| POST | `/messages/{id}/feedback` | `{value: -1 \| 0 \| 1}` |
| GET | `/health` | `{status, db, version, model}` |

### SSE stream

Events in order: `meta`, then `tool_start` / `tool_end` (per tool call), `token`..., `citations`,
`title` (first exchange only), `done`; or `error`. A ping comment is sent every 15 s. Aborting the
request stops generation and saves the partial answer with `status: "stopped"`.

```bash
TOKEN=<access_token>
curl -N http://localhost:8000/api/chat/stream \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"content": "Latest news on ISRO"}'

# upload a document to a conversation, then ask about it
curl -X POST http://localhost:8000/api/documents -H "Authorization: Bearer $TOKEN" \
  -F file=@notes.pdf -F conversation_id=<conversation_id>
curl -N http://localhost:8000/api/chat/stream -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"conversation_id": "<conversation_id>", "content": "Summarise chapter 2"}'
```

## Notes

- Logging: pretty in dev, JSON in prod, with a request id; every LLM call logs model, latency and
  token counts. API keys are never logged (HTTP client loggers are set to WARNING).
- On startup, documents stuck in `processing` for more than 10 minutes are marked `failed`.
- Docker: `docker compose up -d --build` runs db + backend (migrations run on container start).
