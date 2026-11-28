/**
 * remark plugin: turns `[n]` markers in prose into `citation` nodes that react-markdown renders as
 * a `cite` element with an `n` property. Code blocks and inline code are separate mdast node types,
 * so markers inside them are never touched.
 */
interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  data?: { hName?: string; hProperties?: Record<string, unknown> }
}

const MARKER = /\[(\d{1,3})\]/g
const SKIP = new Set(['code', 'inlineCode', 'link', 'linkReference', 'definition', 'html'])

export function splitCitations(text: string): MdNode[] | null {
  const out: MdNode[] = []
  let last = 0
  let found = false
  for (const m of text.matchAll(MARKER)) {
    found = true
    const idx = m.index ?? 0
    if (idx > last) out.push({ type: 'text', value: text.slice(last, idx) })
    out.push({
      type: 'citation',
      data: { hName: 'cite', hProperties: { n: Number(m[1]) } },
      children: [{ type: 'text', value: m[0] }],
    })
    last = idx + m[0].length
  }
  if (!found) return null
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) })
  return out
}

function walk(node: MdNode): void {
  if (!node.children || SKIP.has(node.type)) return
  const next: MdNode[] = []
  for (const child of node.children) {
    if (child.type === 'text' && child.value) {
      const parts = splitCitations(child.value)
      if (parts) next.push(...parts)
      else next.push(child)
    } else {
      walk(child)
      next.push(child)
    }
  }
  node.children = next
}

export function remarkCitations() {
  return (tree: MdNode) => walk(tree)
}
