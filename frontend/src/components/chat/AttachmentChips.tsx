import { AlertCircle, Check, FileText, Loader2, X } from 'lucide-react'
import { Tooltip } from '@/components/ui/Tooltip'
import { cn } from '@/lib/cn'
import type { AttachmentItem } from '@/hooks/useAttachments'

function StatusIcon({ item }: { item: AttachmentItem }) {
  if (item.state === 'uploading') {
    return (
      <span className="flex items-center gap-1 text-xs tabular-nums text-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
        {item.progress ?? 0}%
      </span>
    )
  }
  if (item.state === 'processing') {
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
  }
  if (item.state === 'ready') {
    return <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
  }
  const msg = item.error || 'Processing failed'
  return (
    <Tooltip label={msg}>
      <span
        tabIndex={0}
        role="img"
        aria-label={`Failed: ${msg}`}
        className="flex h-4 w-4 items-center justify-center rounded-full"
      >
        <AlertCircle className="h-4 w-4 text-danger" aria-hidden="true" />
      </span>
    </Tooltip>
  )
}

const STATE_LABEL: Record<AttachmentItem['state'], string> = {
  uploading: 'Uploading',
  processing: 'Processing',
  ready: 'Ready',
  failed: 'Failed',
}

interface Props {
  items: AttachmentItem[]
  onRemove: (item: AttachmentItem) => void
}

export function AttachmentChips({ items, onRemove }: Props) {
  return (
    <ul aria-label="Attached files" className="contents">
      {items.map((item) => (
        <li
          key={item.id}
          data-state={item.state}
          className={cn(
            'flex max-w-[16rem] items-center gap-2 rounded-xl bg-surface py-1 pl-2.5 pr-1 text-sm text-text transition-colors duration-150',
            item.state === 'failed' && 'ring-1 ring-danger/40',
          )}
        >
          <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 truncate" title={item.filename}>
            {item.filename}
          </span>
          <span className="sr-only">{STATE_LABEL[item.state]}</span>
          <StatusIcon item={item} />
          <button
            type="button"
            aria-label={`Remove ${item.filename}`}
            onClick={() => onRemove(item)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-hover hover:text-text"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
