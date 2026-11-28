# Chatter frontend

React 18 + Vite 7 + TypeScript (strict) + Tailwind 3. Server state with TanStack Query, client state
with Zustand, streaming chat over SSE (`fetch` + `ReadableStream`), PDF sources with `react-pdf` 9.

## Setup

```bash
cd frontend
npm install
cp .env.example .env        # optional; see Environment
npm run dev                 # http://localhost:5173
```

### Running against the backend (port 8000)

1. Start the FastAPI backend so it listens on `http://localhost:8000` (see `backend/README.md`).
2. `npm run dev`. Vite proxies every `/api/*` request to `VITE_API_URL` (default
   `http://localhost:8000`), so the browser sees a single origin and the HttpOnly refresh cookie
   (`Path=/api/auth`) works without CORS configuration.
3. Register, upload a PDF with the paperclip (or drag it onto the chat), ask about it, and click a
   citation to open the Source panel.

## Environment

| Variable       | Default                 | Purpose                                     |
| -------------- | ----------------------- | ------------------------------------------- |
| `VITE_API_URL` | `http://localhost:8000` | Target of the dev-server `/api` proxy only. |

The built app calls `/api/...` on its own origin, so serve it behind a reverse proxy that forwards
`/api` to the backend.

## Scripts

| Script              | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm run dev`       | Vite dev server with the `/api` proxy                   |
| `npm run build`     | Type-check (`tsc -b`) and production build into `dist/` |
| `npm run lint`      | ESLint (`no-explicit-any` is an error)                  |
| `npm run typecheck` | `tsc --noEmit` for app and node configs                 |
| `npm test`          | Vitest + React Testing Library + MSW (happy-dom)        |
| `npm run format`    | Prettier                                                |

`node scripts/screenshots.mjs` (with `npm run dev` running) mocks the API through Playwright routes
and writes PNGs to `screenshots/`, including a generated PDF for the Source panel. No backend needed.

## Why `overrides: { rollup: "npm:@rollup/wasm-node" }`

Some Windows machines run Application Control / WDAC policies that block loading unsigned native
`.node` binaries. Rollup normally ships a native binary per platform, and Vite 7 fails to start
when it cannot load it. `@rollup/wasm-node` is the same Rollup compiled to WebAssembly, so it needs
no native module. Keep the override, Vite 7, Vitest 3 and `@vitejs/plugin-react` 4 as they are, or
the dev server, build and tests stop working on such machines. Tests use `happy-dom` instead of
jsdom for the same reason (no native dependencies).

`react-pdf` is pinned to v9 because v10 requires React 19.

## Keyboard shortcuts

| Key            | Action                                                      |
| -------------- | ----------------------------------------------------------- |
| `Ctrl/Cmd + K` | New chat                                                    |
| `/`            | Focus the message box (when not typing)                     |
| `Esc`          | Close the Source panel, otherwise stop the streaming answer |
| `Enter`        | Send; `Shift + Enter` inserts a newline                     |

Menus, popovers, the delete dialog, the mobile sidebar drawer and the mobile Source sheet close on
`Esc` and return focus to the element that opened them; the modal ones trap `Tab`.

## Layout of `src/`

- `lib/` `api.ts` (fetch wrapper, shared single-flight refresh), `sse.ts` (stream parser),
  `upload.ts` (XHR upload with progress), `citations.ts` (`[n]` remark plugin), `highlight.ts`.
- `stores/` auth (token in memory only), chat (live streaming messages), uploads (in-flight files).
- `hooks/` queries, `useSendMessage` (stream to store), `useAttachments` (upload, 2 s polling, detach).
- `components/chat` message list, tool chips, citation chips, sources list, composer, attachments.
- `components/sources` Source panel; `PdfSource` (react-pdf) is lazy-loaded so pdf.js stays out of the
  main bundle and only downloads the first time a citation is opened.

## Design tokens

All colours, radii and shadows live in `tailwind.config.ts`; components use token classes only.
`muted` is `#757086` (slightly darker than the brief's `#8A859A`) to keep 4.5:1 contrast on the
tinted backgrounds.
