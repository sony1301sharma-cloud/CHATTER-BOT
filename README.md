# Chatter

A full-stack AI chat assistant powered by Google Gemini, featuring token-by-token Server-Sent Events (SSE) streaming, live Google News RSS retrieval, and document Q&A (RAG) with clickable, page-level citations.

## Features

- **Streaming AI Chat:** Real-time responses from Google Gemini streamed over SSE (`fetch` + `ReadableStream`), rendered as GitHub-flavored Markdown with syntax-highlighted code blocks.
- **Document Q&A (RAG) with Citations:** Upload PDF, DOCX, TXT, or MD files to a conversation. Answers grounded in your documents include numbered citations (`[1]`, `[2]`, …) that open a Source panel—jumping directly to the matching PDF page or text snippet.
- **Live News Tool Calling:** The assistant uses Gemini tool calling to fetch current headlines from Google News RSS feeds and cites article sources with links.
- **Tool Status Indicators:** Live status chips show when the assistant is searching your documents or fetching news.
- **Conversation Management & Feedback:** Create, rename, and delete conversations in a persistent sidebar, and rate assistant messages with thumbs up/down feedback.
- **Authentication:** Email and password sign-up/login using JWT access tokens (stored in memory) and rotating HttpOnly refresh cookies, with per-IP rate limiting.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript (strict), Vite 7, Tailwind CSS 3, TanStack Query, Zustand, React Router, `react-markdown`, `react-pdf` 9 |
| **Backend** | Python 3.11+, FastAPI, Uvicorn, `sse-starlette`, LangChain (`langchain-google-genai`), PyMuPDF, `python-docx`, `feedparser`, `slowapi` |
| **Database** | PostgreSQL 16 with `pgvector`, SQLAlchemy 2 (async) + `asyncpg`, Alembic |
| **Testing & Tooling** | `pytest`, `pytest-asyncio`, `ruff` (backend); Vitest, React Testing Library, MSW, ESLint, Prettier (frontend); Docker Compose |

## Project Structure

```text
Chatter-Suhana/
├── backend/              # FastAPI app, LangChain agent, RAG pipeline, Alembic migrations, pytest suite
├── frontend/             # React + Vite + TypeScript UI, Vitest suite, Playwright screenshot script
├── db/                   # Postgres init script (creates the `chatter_test` database)
├── docs/                 # Backend and frontend architecture & API specs
└── docker-compose.yml    # Postgres (pgvector), backend, frontend dev server, and test runner
```

## Quick Start (Docker Compose)

1. **Configure backend environment variables:**

   ```bash
   cp backend/.env.example backend/.env
   ```

   Edit `backend/.env` and set:
   - `GOOGLE_API_KEY` — your Google Gemini API key.
   - `JWT_SECRET` — a random string of at least 32 characters (e.g., `openssl rand -hex 32`). When running in Docker, `APP_ENV` is `prod`, and the backend will refuse to start with the default placeholder secret.

2. **Start all services:**

   ```bash
   docker compose up -d --build
   ```

   > If port `5432` is already in use on your machine, set `DB_HOST_PORT=5433` before running `docker compose` (e.g., `DB_HOST_PORT=5433 docker compose up -d --build`).

3. **Open the app:**
   - Frontend: `http://localhost:5173`
   - Backend health check: `http://localhost:8000/api/health`

## Local Development

If you prefer running the backend and frontend directly on your host machine while keeping PostgreSQL in Docker:

### 1. Start the database

```bash
docker compose up -d db
```

### 2. Run the backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]"
cp .env.example .env               # Set GOOGLE_API_KEY and JWT_SECRET (and DB port if changed)
alembic upgrade head
uvicorn app.main:app --reload      # Listens on http://localhost:8000
```

### 3. Run the frontend

```bash
cd frontend
npm install
cp .env.example .env               # Optional; defaults VITE_API_URL to http://localhost:8000
npm run dev                        # Listens on http://localhost:5173 and proxies /api/*
```

See [backend/README.md](backend/README.md) and [frontend/README.md](frontend/README.md) for full environment variable tables, API endpoints, and keyboard shortcuts.

## Testing & Linting

### Backend

Tests run against the `chatter_test` database and mock Gemini and news HTTP calls (no `GOOGLE_API_KEY` or network access required).

```bash
# Reference run in Docker (Linux)
docker compose --profile test run --rm backend-test

# Or on the host (from backend/)
pytest
ruff check . && ruff format --check .
```

### Frontend

```bash
cd frontend
npm test          # Vitest + React Testing Library + MSW
npm run lint      # ESLint
npm run typecheck # TypeScript check
npm run build     # Production build into frontend/dist/
```

## Documentation

- [Backend README](backend/README.md) — Backend setup, environment variables, SSE event flow, and API routes
- [Frontend README](frontend/README.md) — Frontend setup, scripts, keyboard shortcuts, and design tokens
- [Backend Brief](docs/backend-brief.md) — Full backend architecture and shared API contract
- [Frontend Brief](docs/frontend-brief.md) — UI layout, visual tokens, and interaction specification
