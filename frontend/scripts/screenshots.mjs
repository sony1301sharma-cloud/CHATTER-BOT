// Usage: npm run dev (in another shell), then: node scripts/screenshots.mjs
// Mocks the API with Playwright routes so no backend is needed.
import { chromium } from '@playwright/test'

const base = process.env.APP_URL ?? 'http://localhost:5173'
const day = 86_400_000
const ago = (d) => new Date(Date.now() - d * day).toISOString()
const user = {
  id: 'u1',
  email: 'ada@example.com',
  display_name: 'Ada Lovelace',
  created_at: ago(30),
}
const items = [
  { id: 'c1', title: 'Explain SSE streaming', updated_at: ago(0) },
  { id: 'c2', title: 'Latest news about ISRO', updated_at: ago(0) },
  { id: 'c3', title: 'DBMS normalization notes', updated_at: ago(1) },
  { id: 'c4', title: 'Trip planning for Goa', updated_at: ago(4) },
  { id: 'c5', title: 'Resume feedback', updated_at: ago(20) },
]
const msg = (id, role, content) => ({
  id,
  role,
  content,
  status: 'complete',
  citations: [],
  tool_calls: [],
  feedback: null,
  created_at: ago(0),
})


// ---- tiny multi-page PDF (Helvetica text) so the Source panel can render a real document ----
function makePdf(pages) {
  const objs = []
  const add = (body) => objs.push(body) && objs.length
  const catalog = add('') // 1
  const pagesObj = add('') // 2
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>') // 3
  const kids = []
  for (const lines of pages) {
    const text = lines
      .map((l, i) => `BT /F1 13 Tf 56 ${720 - i * 22} Td (${l.replace(/[()]/g, '')}) Tj ET`)
      .join('\n')
    const content = add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
    const page = add(
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    )
    kids.push(`${page} 0 R`)
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((body, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(out, 'latin1')
}
const SNIPPET = 'Second normal form removes partial dependencies on the primary key'
const pdf = makePdf([
  ['Database Normalization Notes', 'Chapter 1: Introduction to relations and keys.'],
  [
    'Chapter 2: Normal forms',
    'First normal form requires atomic column values.',
    SNIPPET,
    'Third normal form removes transitive dependencies.',
  ],
  ['Chapter 3: Denormalization and trade-offs.'],
])
const cite = (n, page, snippet) => ({
  n,
  type: 'document',
  document_id: 'd1',
  chunk_id: `k${n}`,
  filename: 'dbms_notes.pdf',
  page,
  snippet,
  title: null,
  url: null,
  source: null,
  published_at: null,
})
const docs = [
  {
    id: 'd1',
    filename: 'dbms_notes.pdf',
    mime_type: 'application/pdf',
    size_bytes: 52_000,
    page_count: 3,
    status: 'ready',
    error: null,
    created_at: ago(0),
  },
  {
    id: 'd2',
    filename: 'syllabus.docx',
    mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    size_bytes: 20_000,
    page_count: null,
    status: 'processing',
    error: null,
    created_at: ago(0),
  },
]

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function mock(page) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url())
    const p = url.pathname
    if (p === '/api/auth/refresh') return json(route, { access_token: 't', user })
    if (p === '/api/health')
      return json(route, { status: 'ok', db: 'ok', version: '1', model: 'gemini-2.5-flash' })
    if (p === '/api/conversations') return json(route, { items, next_cursor: null })
    if (p === '/api/conversations/c1')
      return json(route, {
        id: 'c1',
        title: 'Explain SSE streaming',
        created_at: ago(0),
        updated_at: ago(0),
        documents: [],
        messages: [
          msg('m1', 'user', 'Explain SSE streaming in a few lines'),
          msg(
            'm2',
            'assistant',
            '## Server-Sent Events\n\nSSE is a **one-way** stream over plain HTTP.\n\n- Server sends `text/event-stream`\n- Client reads events as they arrive\n- Comment lines starting with `:` are keep-alives\n\n```ts\nfor await (const ev of streamChat(body)) {\n  console.log(ev.event)\n}\n```\n\n| Feature | SSE | WebSocket |\n|---|---|---|\n| Direction | one-way | two-way |\n| Transport | HTTP | WS |\n',
          ),
        ],
      })
    if (p === '/api/conversations/c3')
      return json(route, {
        id: 'c3',
        title: 'DBMS normalization notes',
        created_at: ago(1),
        updated_at: ago(1),
        documents: docs,
        messages: [
          msg('n1', 'user', 'What does second normal form do, and what is new in DBMS research?'),
          {
            ...msg(
              'n2',
              'assistant',
              'Second normal form (2NF) removes partial dependencies on the primary key [1], after first normal form guarantees atomic values [2].\n\nIn the news, a new open-source database engine was announced this week [3].',
            ),
            tool_calls: [
              { name: 'search_documents', input: { query: '2NF' }, summary: '5 passages from 1 document' },
              { name: 'get_news', input: { query: 'database' }, summary: '6 headlines' },
              { name: 'get_current_datetime', input: {}, summary: '2025-03-04' },
            ],
            citations: [
              cite(1, 2, SNIPPET),
              cite(2, 2, 'First normal form requires atomic column values.'),
              {
                n: 3,
                type: 'web',
                document_id: null,
                chunk_id: null,
                filename: null,
                page: null,
                snippet: '',
                title: 'New open-source database engine goes public',
                url: 'https://example.com/db-engine',
                source: 'The Hindu',
                published_at: ago(1),
              },
            ],
          },
        ],
      })
    if (p === '/api/documents/d1/file')
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: pdf })
    if (p.startsWith('/api/documents/d2'))
      return json(route, docs[1])
    return json(route, { error: { code: 'not_found', message: 'nf' } }, 404)
  })
}

const browser = await chromium.launch()
const shots = [
  ['home-1280x800.png', '/', { width: 1280, height: 800 }],
  ['home-390x844.png', '/', { width: 390, height: 844 }],
  ['chat-1280x800.png', '/c/c1', { width: 1280, height: 800 }],
]
for (const [file, path, viewport] of shots) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await mock(page)
  await page.goto(base + path)
  await page.waitForSelector('textarea')
  await page.waitForTimeout(700)
  await page.screenshot({ path: `screenshots/${file}` })
  if (viewport.width < 600) {
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'screenshots/drawer-390x844.png' })
  }
  await ctx.close()
}

// ---- phase 5-7 shots ----
async function open(viewport, path) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await mock(page)
  await page.goto(base + path)
  await page.waitForSelector('textarea')
  await page.waitForTimeout(700)
  return { ctx, page }
}

{
  const { ctx, page } = await open({ width: 1280, height: 800 }, '/c/c3')
  await page.getByRole('button', { name: /Sources \(3\)/ }).click()
  await page.getByRole('button', { name: /Citation 1/ }).hover()
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'screenshots/cited-1280x800.png' })

  // drag overlay
  await page.mouse.move(10, 10)
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer()
    d.items.add(new File(['x'], 'notes.pdf', { type: 'application/pdf' }))
    return d
  })
  await page.dispatchEvent('textarea', 'dragenter', { dataTransfer: dt })
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'screenshots/drop-1280x800.png' })
  await ctx.close()
}
{
  const { ctx, page } = await open({ width: 1280, height: 800 }, '/c/c3')
  await page.getByRole('button', { name: /Citation 1/ }).click()
  await page.waitForSelector('.pdf-mark', { state: 'attached', timeout: 15000 }).catch(() => undefined)
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'screenshots/source-panel-1280x800.png' })
  await ctx.close()
}
{
  const { ctx, page } = await open({ width: 390, height: 844 }, '/c/c3')
  await page.getByRole('button', { name: /Citation 1/ }).click()
  await page.waitForSelector('.pdf-mark', { state: 'attached', timeout: 15000 }).catch(() => undefined)
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'screenshots/source-panel-390x844.png' })
  await ctx.close()
}
await browser.close()
