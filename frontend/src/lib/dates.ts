import type { ConversationSummary } from '@/types/api'

export type DateGroup = 'Today' | 'Yesterday' | 'Previous 7 days' | 'Older'
const ORDER: DateGroup[] = ['Today', 'Yesterday', 'Previous 7 days', 'Older']

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function groupFor(iso: string, now: Date = new Date()): DateGroup {
  const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days <= 7) return 'Previous 7 days'
  return 'Older'
}

export function groupConversations(
  items: ConversationSummary[],
  now: Date = new Date(),
): { label: DateGroup; items: ConversationSummary[] }[] {
  const map = new Map<DateGroup, ConversationSummary[]>()
  for (const c of items) {
    const g = groupFor(c.updated_at, now)
    map.set(g, [...(map.get(g) ?? []), c])
  }
  return ORDER.filter((g) => map.has(g)).map((label) => ({ label, items: map.get(label) ?? [] }))
}

export function formatDate(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
