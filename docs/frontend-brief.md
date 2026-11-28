# Chatter — Frontend brief (React + Vite + TypeScript)

This is the authoritative spec for the frontend, in `frontend/`. The backend is in `backend/` (FastAPI). The API contract is in `docs/backend-brief.md` §6. That is the source of truth, and §5 below summarises it. Once `backend/README.md` and `backend/app/api/` exist, verify against them.

## 0. Orchestrator notes

- OS: Windows 11; repo root `D:\MINOR PROJECT\Chatter-Suhana` (path has a space, so quote it). Node 24, npm 11.
- The screenshot referenced below was NOT provided. Follow the textual design spec (tokens + layout) precisely; that is the target look.
- Do not commit; the orchestrator handles git. Never touch `backend/`.

## 1. What the app does

- Email + password sign-up and login (no Google/OAuth).
- A chat screen where answers **stream in token by token** (SSE), rendered as Markdown.
- Users can **attach documents** (PDF, DOCX, TXT, MD) to a chat. Answers based on them show **numbered citations**; clicking one opens the source (the PDF at the right page, or the text snippet).
- News answers (from Google News RSS on the backend) show citations that link to the articles.
- While the assistant works, small **tool status chips** show what it is doing ("Searching your documents…", "Fetching latest news…").
- Saved conversations in a sidebar; rename, delete, start new.

## 2. Tech stack (use exactly these)

| Area | Choice |
|---|---|
| Build | Vite + React 18 + TypeScript (strict) |
| Styling | Tailwind CSS (v3 config file or v4 `@theme`, whichever Vite template installs; tokens in §3) |
| Routing | React Router (data router not required) |
| Server state | TanStack Query |
| Client state | Zustand (auth token, streaming state) |
| Markdown | `react-markdown` + `remark-gfm` + `rehype-highlight` (+ a light highlight.js theme) |
| PDF viewer | `react-pdf` (configure the pdf.js worker for Vite) |
| Icons | `lucide-react` |
| Toasts | `sonner` |
| Forms | `react-hook-form` + `zod` |
| Tests | Vitest + React Testing Library + MSW |
| Lint | ESLint + Prettier |

Do **not** use axios. Write a small `fetch` wrapper.

## 3. Visual design

The look is **soft, airy, light, lavender**. Lots of white space, no heavy borders, no dark mode needed.

### Design tokens (add to Tailwind theme and use everywhere; no ad-hoc hex values in components)

| Token | Value | Used for |
|---|---|---|
| `bg` | `#FCFBFE` | Main chat area background (near-white with a hint of lavender) |
| `sidebar` | `#F7F5FB` | Sidebar background |
| `surface` | `#FFFFFF` | Cards, "New chat" button, popovers |
| `composer` | `#F4F1FA` | Message input pill background |
| `active` | `#EDE8FA` | Selected conversation row |
| `hover` | `#F1EDF9` | Row/button hover |
| `border` | `#ECE8F4` | Hairline borders (1px), sidebar right edge |
| `primary` | `#7C5CBF` | Main accent: heading text, links, focus rings |
| `primary-strong` | `#6B4BAE` | Hover/pressed accent |
| `send` | `#A68BEA` | Send button fill (lighter lavender) |
| `send-disabled` | `#D9CEF5` | Send button when input is empty |
| `text` | `#2A2540` | Body text |
| `muted` | `#8A859A` | Placeholders, timestamps, footer text |
| `danger` | `#D9475B` | Errors, delete |
| `success` | `#3E9B6A` | Ready status |

- **Font:** Inter (via `@fontsource/inter`), 15 px body, line-height 1.6.
- **Radii:** buttons and rows `rounded-xl` (12px), composer `rounded-full` when single-line / `rounded-3xl` when it grows, send button fully round.
- **Shadows:** almost none. Only the "New chat" card and composer get `shadow-[0_1px_2px_rgba(60,40,120,0.06)]`.
- **Focus:** visible 2px `primary` ring with offset, on every interactive element.

### Layout (desktop ≥ 1024 px)

```
┌──────────────┬────────────────────────────────────────────────┐
│ [+ New chat] │                                                │
│ ▸ active row │                                                │
│   other row  │          What can I help with?                 │
│   ...        │      (shown only when chat is empty)           │
│              │                                                │
│              │                                                │
│              │   ┌──────────────────────────────────────┐     │
│ model • News │   │ 📎 Message the assistant…        (↑) │     │
│ RSS   [user] │   └──────────────────────────────────────┘     │
│              │   AI can make mistakes. Check important info. │
└──────────────┴────────────────────────────────────────────────┘
```

- **Sidebar:** 260 px wide, `sidebar` bg, 1px `border` on the right, padding 12px.
  - Top: full-width "New chat" button: white `surface` card, `rounded-xl`, a `+` icon on the left, label "New chat" in `text`, 44px tall.
  - Conversation list below with 8px gap: each row 40px, `rounded-xl`, truncated title, `muted` text for inactive; active row has `active` background and `text` colour. On hover show a `⋯` button with Rename / Delete menu. Group by "Today", "Yesterday", "Previous 7 days", "Older" with small `muted` uppercase labels.
  - Bottom: small `muted` 12px text: "`<model name>` • Google News RSS" (read model name from `GET /api/health`), then the user's avatar circle (initials) + display name with a menu (Log out).
  - Collapsible with a toggle icon at top; on screens < 1024 px it becomes an off-canvas drawer with a backdrop.
- **Main area:** `bg` background. Content column max-width 760 px, centred.
- **Empty state:** the heading **"What can I help with?"** centred vertically and horizontally (slightly above centre), 28px, font-weight 600, colour `primary`. Below it 4 suggestion chips in a 2×2 grid: "Summarize my document", "Latest tech news in India", "Explain a concept simply", "What's today's date?": white `surface`, `border`, `rounded-xl`, `muted` text; clicking one sends it.
- **Composer:** pinned to the bottom of the content column, 24px from the bottom edge. `composer` background, `rounded-full`, height 52px, padding-left 20px, placeholder "Message the assistant…" in `muted`. Auto-grows up to 8 lines (then scrolls) and switches to `rounded-3xl` when multi-line. Left: paperclip icon button (attach). Right: a **36px round send button** with a white up-arrow icon (`send` fill, `send-disabled` when empty). While streaming, the send button becomes a stop button (white square icon on `primary`). Enter sends, Shift+Enter new line, disabled while a send is in flight.
  - Attached documents appear as chips **above** the composer inside the same pill: file icon, name (truncated), status (spinner while `processing`, check when `ready`, red ! with tooltip when `failed`), `x` to detach.
  - Below the composer: "AI can make mistakes. Check important info." in 12px `muted`, centred.
- **Messages:**
  - User message: right-aligned bubble, `active` background, `text` colour, `rounded-2xl` with a smaller bottom-right radius, max-width 80%.
  - Assistant message: no bubble, full width of the column, left-aligned, a small 24px round avatar with a sparkle icon in `primary`. Rendered Markdown: headings, lists, tables (with `border` lines and `hover` header bg), fenced code blocks (light theme, copy button on hover, language label), inline code with `composer` bg.
  - While streaming: a blinking caret at the end of the text; before the first token, a three-dot "thinking" indicator.
  - Under each finished assistant message: icon buttons (copy, thumbs up, thumbs down, regenerate on the last message only) in `muted`, visible on hover (always visible on touch).
  - Tool chips above the answer text: pill with icon + label, `composer` bg, `muted` text: `search_documents` → "Searching your documents…" → "Found 5 passages" with a check; `get_news` → "Fetching latest news…" → "6 headlines"; `get_current_datetime` → "Checking the date…". Running state has a subtle shimmer.
- **Citations:**
  - In the answer text, replace `[n]` markers with small superscript chips: `primary` text on `active` bg, rounded, 11px. Hovering shows a popover card: for documents → file icon, filename, "Page 7", snippet (3 lines max); for web → source name, title, date. Clicking a document citation opens the **Source panel**; clicking a web citation opens the URL in a new tab (`rel="noopener noreferrer"`).
  - Below the answer, a collapsible "Sources (n)" row listing each citation as a compact card.
- **Source panel:** slides in from the right (420 px, full-screen sheet on mobile), `surface` bg, `border` left. Header: filename, page, close button. For PDFs, render with `react-pdf` at the cited page, scroll it into view, and highlight the cited snippet (use the text layer: find the snippet's first ~60 chars and wrap matches in a `<mark>` with `active` bg). Page navigation (prev/next, "page X of Y"). For DOCX/TXT/MD, show the chunk text from `GET /api/documents/{id}/chunks/{chunk_id}` with the snippet highlighted.
- **Auth pages (`/login`, `/register`):** same `bg`. Centred card 400px wide, `surface`, `border`, `rounded-2xl`, padding 32px. App name "Chatter" in `primary` 24px semibold at top + one muted line ("Sign in to continue" / "Create your account"). Inputs 44px, `rounded-xl`, `border`, focus ring `primary`. Full-width primary button (`primary` bg, white text, `primary-strong` hover). Link to switch between login/register. Inline field errors from zod and from the API (`validation_error.fields`, `invalid_credentials` → "Incorrect email or password").
- **Motion:** 150–200 ms ease-out for hovers, panel slide, and chip state changes. Respect `prefers-reduced-motion`.
- **Responsive:** works from 360 px wide. On mobile the composer stays pinned above the keyboard (`dvh` units).

## 4. Project structure

```
frontend/
├─ src/
│  ├─ main.tsx, App.tsx, router.tsx
│  ├─ styles/index.css              # Tailwind + font + highlight theme
│  ├─ lib/
│  │  ├─ api.ts                     # fetch wrapper, auth header, refresh-on-401, ApiError
│  │  ├─ sse.ts                     # POST + ReadableStream SSE parser (async generator)
│  │  ├─ citations.ts               # [n] → chip transformation for react-markdown
│  │  └─ dates.ts                   # sidebar grouping
│  ├─ types/api.ts                  # User, Conversation, Message, Citation, Document, SSE event union
│  ├─ stores/
│  │  ├─ auth.ts                    # access token in memory, user, status
│  │  └─ chat.ts                    # streaming message state per conversation
│  ├─ hooks/                        # useConversations, useConversation, useDocuments, useSendMessage, useDocumentPolling
│  ├─ components/
│  │  ├─ layout/AppShell.tsx, Sidebar.tsx, ConversationList.tsx, UserMenu.tsx
│  │  ├─ chat/ChatView.tsx, EmptyState.tsx, MessageList.tsx, UserMessage.tsx, AssistantMessage.tsx,
│  │  │       Markdown.tsx, CodeBlock.tsx, ToolChips.tsx, CitationChip.tsx, SourcesList.tsx,
│  │  │       MessageActions.tsx, Composer.tsx, AttachmentChips.tsx
│  │  ├─ sources/SourcePanel.tsx, PdfSource.tsx, TextSource.tsx
│  │  ├─ auth/LoginPage.tsx, RegisterPage.tsx, RequireAuth.tsx
│  │  └─ ui/Button.tsx, IconButton.tsx, Input.tsx, Menu.tsx, Popover.tsx, Dialog.tsx, Spinner.tsx, Tooltip.tsx
│  └─ test/ (MSW handlers, setup)
├─ .env.example                     # VITE_API_URL=http://localhost:8000
└─ vite.config.ts                   # dev proxy /api → VITE_API_URL
```

Routes: `/login`, `/register`, `/` (new chat), `/c/:conversationId`. Everything except auth pages is wrapped in `RequireAuth`.

## 5. API contract (summary; full version in docs/backend-brief.md §6)

- Base `/api`, JSON. Errors: `{"error": {"code", "message", "fields"?}}`.
- **Auth:** `POST /auth/register {email,password,display_name}` → `{access_token,user}`; `POST /auth/login {email,password}` → `{access_token,user}`; `POST /auth/refresh` (uses HttpOnly cookie) → `{access_token,user}`; `POST /auth/logout` → 204; `GET /auth/me` → `{user}`.
- **Conversations:** `GET /conversations?limit&cursor` → `{items:[{id,title,updated_at}], next_cursor}`; `POST /conversations`; `GET /conversations/{id}` → `{id,title,documents:[Document],messages:[Message]}`; `PATCH /conversations/{id} {title}`; `DELETE /conversations/{id}`; `POST /conversations/{id}/documents {document_id}`; `DELETE /conversations/{id}/documents/{document_id}`.
- **Documents:** `POST /documents` multipart (`file`, optional `conversation_id`) → 202 `Document{status:"processing"}`; `GET /documents`; `GET /documents/{id}`; `GET /documents/{id}/file`; `GET /documents/{id}/chunks/{chunk_id}` → `{id,page,content}`; `DELETE /documents/{id}`.
- **Feedback:** `POST /messages/{id}/feedback {value:-1|0|1}`.
- **Health:** `GET /health`.
- **Chat stream:** `POST /chat/stream {conversation_id?, content}` → `text/event-stream` with events:
  `meta {conversation_id,user_message_id,assistant_message_id}` → `tool_start {id,name,input}` / `tool_end {id,name,summary,source_count}` → `token {delta}` (many) → `citations {items:[Citation]}` → `title {conversation_id,title}` (first exchange only) → `done {assistant_message_id, final_content, model, latency_ms, input_tokens, output_tokens, status}`; or `error {code,message}`.
- `Citation = {n, type:"document"|"web", document_id, chunk_id, filename, page, snippet, title, url, source, published_at}`.

## 6. Auth handling

- Access token lives **in memory only** (Zustand), never in localStorage. The refresh token is an HttpOnly cookie set by the backend, so all fetches use `credentials: "include"`.
- On app load: call `POST /auth/refresh`; success → logged in, failure → show login. Show a full-screen soft spinner meanwhile (no flash of the login page).
- `api.ts`: on a 401, call refresh **once** (share a single in-flight refresh promise between concurrent requests), retry the original request, and on a second failure clear auth and redirect to `/login?next=<path>`.
- Logout: call `/auth/logout`, clear Query cache and stores, go to `/login`.

## 7. Streaming implementation

- `lib/sse.ts`: `async function* streamChat(body, signal)`: `fetch` POST with the auth header and `Accept: text/event-stream`, read `response.body.getReader()`, decode with `TextDecoder`, buffer, split events on blank lines, parse `event:` and `data:` lines (data may span multiple lines), ignore comment lines starting with `:` (keep-alive pings), yield typed events. If the response is not 2xx, parse the JSON error and throw `ApiError`. Handle a 401 by refreshing once and retrying before any bytes are read.
- `useSendMessage`:
  1. Optimistically add the user message and an empty assistant message (status `streaming`) to the chat store.
  2. On `meta`: if this was a new chat, `navigate('/c/' + conversation_id, {replace: true})` without remounting the stream (the stream state lives in the store, keyed by a temporary id, then re-keyed by `conversation_id`); store real message ids.
  3. On `tool_start`/`tool_end`: update tool chips.
  4. On `token`: append `delta`. **Batch updates with `requestAnimationFrame`** so rendering stays smooth on long answers.
  5. On `citations`: attach them. On `done`: replace the text with `final_content` (its citation numbers are final) and mark complete. On `title`: update the sidebar cache.
  6. Then invalidate `['conversations']` and `['conversation', id]` queries.
- **Stop:** an `AbortController`; the stop button aborts, and the message is marked `stopped` with a small muted "Stopped" label.
- **Errors:** an inline error row under the assistant message ("Something went wrong. Retry") + toast; Retry re-sends the same user text.
- **Auto-scroll:** keep pinned to the bottom while streaming *unless* the user has scrolled up; then show a round "↓" jump button above the composer.

## 8. Documents

- Attach via the paperclip (file picker, `accept=".pdf,.docx,.txt,.md"`, multiple) **or drag-and-drop anywhere on the chat area** (full-area overlay "Drop files to add to this chat", `active` tint, dashed `primary` border).
- Client-side checks before upload: extension and ≤ 20 MB; show a toast on rejection.
- Upload with `XMLHttpRequest` (so the chip can show upload %), then poll `GET /documents/{id}` every 2 s while `processing` (TanStack Query `refetchInterval` that stops at `ready`/`failed`).
- If the chat is new (no conversation yet), create it with `POST /conversations` first, then upload with that `conversation_id`.
- Sending is allowed while docs are processing, but show a muted hint under the composer: "Some files are still processing — answers won't include them yet."

## 9. Quality requirements

- TypeScript strict; no `any` in app code.
- Accessibility: semantic landmarks (`nav`, `main`), labelled icon buttons (`aria-label`), keyboard-operable menus/popovers/dialogs (Esc closes, focus is trapped and returned), `aria-live="polite"` on the streaming message region, colour contrast ≥ 4.5:1 for text (if `muted` fails on a background, darken it slightly).
- Keyboard shortcuts: `Ctrl/Cmd+K` new chat, `Esc` stops streaming / closes the panel, `/` focuses the composer.
- Markdown is rendered safely (no `rehype-raw`); links open in new tabs with `rel="noopener noreferrer"`.
- Loading states: skeleton rows in the sidebar, skeleton bubbles when opening a chat.
- Document `title` updates to the conversation title.

## 10. Tests (Vitest + RTL + MSW)

- `sse.ts` parser: multi-line data, events split across chunks, comment pings, a non-2xx JSON error.
- `citations.ts`: `[1][2]` and `[10]` become chips; markers inside code blocks are untouched.
- `api.ts`: concurrent 401s trigger one refresh, then both retries succeed; a failed refresh redirects to login.
- Composer: Enter sends, Shift+Enter adds a newline, empty input disables send, the stop button appears while streaming.
- Chat flow with MSW streaming a fake SSE response: tool chip appears then completes, tokens render, citation chips render, the sidebar title updates.
- Login form: validation messages and the `invalid_credentials` message.

## 11. Build phases

1. Vite + TS + Tailwind setup, design tokens, fonts, UI primitives, AppShell + Sidebar + EmptyState with static data. Capture screenshots of `/` at 1280 px and 390 px (save to `frontend/screenshots/`).
2. Auth: api.ts with refresh logic, auth store, login/register pages, RequireAuth.
3. Conversations: sidebar list with grouping, rename/delete, routing, loading a conversation's messages.
4. Streaming chat: sse.ts, useSendMessage, message rendering, Markdown, code blocks, stop, error, auto-scroll.
5. Tools + citations: tool chips, citation chips + popovers, Sources list.
6. Documents: attach, drag-drop, upload progress, polling, chips; Source panel with react-pdf highlight and text sources.
7. Polish: shortcuts, a11y pass, mobile drawer, empty/loading/error states, tests, README (setup, env, scripts).

Run `npm run lint`, `npm run typecheck` and `npm test` at the end of each phase.

## 12. Definition of done

- `npm install && npm run dev` with the backend running gives a working app at `http://localhost:5173`.
- The empty chat screen matches the design spec (sidebar with white "New chat" card, lavender active row, purple centred heading, rounded lavender composer with a round lavender send button, model/news footer in the sidebar).
- Register → log in → upload a PDF → ask about it → the answer streams with tool chips and clickable citations that open the PDF at the right page with the passage highlighted.
- "Latest news about ISRO" shows a news tool chip and web citations linking to articles.
- Refreshing the page keeps you logged in (refresh cookie); logging out clears everything.
- Lint, typecheck and tests all pass.
