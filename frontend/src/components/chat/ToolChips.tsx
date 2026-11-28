import { Check, FileSearch, Newspaper, CalendarClock, Wrench, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import type { ToolCall } from '@/stores/chat'

interface ToolMeta {
  icon: LucideIcon
  running: string
  done: (count: number | undefined, summary: string | null | undefined) => string
}

/** First integer of a backend summary such as "5 passages from 2 documents". */
function leadingCount(summary: string | null | undefined): number | undefined {
  const m = /^\s*(\d+)/.exec(summary ?? '')
  return m ? Number(m[1]) : undefined
}

const TOOLS: Record<string, ToolMeta> = {
  search_documents: {
    icon: FileSearch,
    running: 'Searching your documents…',
    done: (n, s) =>
      n !== undefined
        ? `Found ${n} ${n === 1 ? 'passage' : 'passages'}`
        : s || 'Searched your documents',
  },
  get_news: {
    icon: Newspaper,
    running: 'Fetching latest news…',
    done: (n, s) =>
      n !== undefined ? `${n} ${n === 1 ? 'headline' : 'headlines'}` : s || 'Fetched the news',
  },
  get_current_datetime: {
    icon: CalendarClock,
    running: 'Checking the date…',
    done: () => 'Checked the date',
  },
}

function toolLabel(tool: ToolCall): { label: string; icon: LucideIcon } {
  const meta = TOOLS[tool.name]
  if (!meta) {
    const pretty = tool.name.replace(/_/g, ' ')
    return {
      icon: Wrench,
      label: tool.status === 'running' ? `Running ${pretty}…` : tool.summary || `Ran ${pretty}`,
    }
  }
  if (tool.status === 'running') return { icon: meta.icon, label: meta.running }
  const count = tool.sourceCount ?? leadingCount(tool.summary)
  return { icon: meta.icon, label: meta.done(count, tool.summary) }
}

export function ToolChips({ tools }: { tools: ToolCall[] }) {
  if (!tools.length) return null
  return (
    <ul aria-label="Tools used" className="mb-2 flex flex-wrap gap-2">
      {tools.map((tool) => {
        const { label, icon: Icon } = toolLabel(tool)
        const running = tool.status === 'running'
        return (
          <li
            key={tool.id}
            data-status={tool.status}
            role={running ? 'status' : undefined}
            className="relative inline-flex items-center gap-1.5 overflow-hidden rounded-full bg-composer px-3 py-1 text-xs text-muted transition-colors duration-150 ease-out"
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
            {!running && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />}
            {running && (
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-surface/70 to-transparent',
                )}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}
