import { useState } from 'react'
import { Check, Copy, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import { IconButton } from '@/components/ui/IconButton'
import { cn } from '@/lib/cn'

interface Props {
  content: string
  feedback: -1 | 0 | 1 | null
  onFeedback: (value: -1 | 0 | 1) => void
  /** Only provided for the last assistant message. */
  onRegenerate?: () => void
}

export function MessageActions({ content, feedback, onFeedback, onRegenerate }: Props) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy to clipboard')
    }
  }

  return (
    <div
      role="group"
      aria-label="Message actions"
      className="-ml-2 mt-1 flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/msg:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <IconButton aria-label={copied ? 'Copied' : 'Copy message'} onClick={() => void copy()}>
        {copied ? (
          <Check className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
      </IconButton>
      <IconButton
        aria-label="Good response"
        aria-pressed={feedback === 1}
        className={cn(feedback === 1 && 'text-primary')}
        onClick={() => onFeedback(feedback === 1 ? 0 : 1)}
      >
        <ThumbsUp className="h-4 w-4" aria-hidden="true" />
      </IconButton>
      <IconButton
        aria-label="Bad response"
        aria-pressed={feedback === -1}
        className={cn(feedback === -1 && 'text-primary')}
        onClick={() => onFeedback(feedback === -1 ? 0 : -1)}
      >
        <ThumbsDown className="h-4 w-4" aria-hidden="true" />
      </IconButton>
      {onRegenerate && (
        <IconButton aria-label="Regenerate response" onClick={onRegenerate}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </IconButton>
      )}
    </div>
  )
}
