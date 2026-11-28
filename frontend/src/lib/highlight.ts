/** Helpers for highlighting a citation snippet inside PDF text items or chunk text. */

const NEEDLE_LEN = 60

export function collapseWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** First ~60 chars of the snippet with whitespace normalised. */
export function needleOf(snippet: string, len = NEEDLE_LEN): string {
  return collapseWs(snippet).slice(0, len).trim()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whitespace-flexible, case-insensitive regex for a normalised needle. */
export function needleRegExp(needle: string): RegExp | null {
  if (!needle) return null
  const src = needle.split(' ').map(escapeRegExp).join('\\s+')
  return new RegExp(src, 'i')
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * PDF text items are small fragments of a line, so a needle usually spans several of them. An item is
 * marked when it contains the needle, or when its own text is (part of) the needle.
 * Returns an HTML string (text is escaped).
 */
export function highlightItemHtml(str: string, needle: string): string {
  const norm = collapseWs(str).toLowerCase()
  if (!needle || norm.length < 3) return escapeHtml(str)
  const re = needleRegExp(needle)
  const m = re?.exec(str)
  if (m) {
    const i = m.index
    return `${escapeHtml(str.slice(0, i))}<mark class="pdf-mark">${escapeHtml(m[0])}</mark>${escapeHtml(str.slice(i + m[0].length))}`
  }
  if (needle.toLowerCase().includes(norm)) return `<mark class="pdf-mark">${escapeHtml(str)}</mark>`
  return escapeHtml(str)
}

/** Split chunk text around the snippet (full snippet first, then its first ~60 chars). */
export function splitAroundSnippet(
  content: string,
  snippet: string,
): { before: string; match: string; after: string } | null {
  for (const needle of [collapseWs(snippet), needleOf(snippet)]) {
    const m = needleRegExp(needle)?.exec(content)
    if (m) {
      return {
        before: content.slice(0, m.index),
        match: m[0],
        after: content.slice(m.index + m[0].length),
      }
    }
  }
  return null
}
