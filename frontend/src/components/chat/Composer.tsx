import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ArrowUp, Paperclip, Square } from 'lucide-react'
import { cn } from '@/lib/cn'
import { IconButton } from '@/components/ui/IconButton'

const LINE_HEIGHT = 24
const MAX_LINES = 8
const PAD_Y = 6

export interface ComposerHandle {
  focus: () => void
}

interface Props {
  onSend: (text: string) => void
  onStop: () => void
  /** A response is streaming: send becomes stop. */
  streaming?: boolean
  /** Disable input entirely (e.g. while a send is in flight). */
  disabled?: boolean
  /** Slot for attachment chips, rendered above the textarea inside the pill (phase 6). */
  attachments?: ReactNode
  /** Paperclip handler (phase 6). When omitted the button is a disabled placeholder. */
  onAttach?: () => void
  /** Optional hint rendered under the pill. */
  hint?: ReactNode
  placeholder?: string
}

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  {
    onSend,
    onStop,
    streaming = false,
    disabled = false,
    attachments,
    onAttach,
    hint,
    placeholder = 'Message the assistant…',
  },
  handle,
) {
  const [value, setValue] = useState('')
  const [multi, setMulti] = useState(false)
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useImperativeHandle(handle, () => ({ focus: () => ref.current?.focus() }), [])

  const resize = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const max = LINE_HEIGHT * MAX_LINES + PAD_Y * 2
    const h = Math.min(el.scrollHeight, max)
    el.style.height = `${h}px`
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden'
    setMulti(h > LINE_HEIGHT + PAD_Y * 2 + 2 || value.includes('\n'))
  }, [value])

  useLayoutEffect(resize, [resize])

  const canSend = value.trim().length > 0 && !disabled && !streaming

  const submit = () => {
    if (!canSend) return
    onSend(value.trim())
    setValue('')
  }

  return (
    <div className="w-full">
      <div
        className={cn(
          'flex flex-col bg-composer px-2 py-2 shadow-soft transition-[border-radius] duration-150 ease-out',
          // the textarea itself has no ring (it would draw a box inside the pill); ring the pill instead
          'has-[textarea:focus]:ring-2 has-[textarea:focus]:ring-primary/40',
          multi || attachments ? 'rounded-3xl' : 'rounded-full',
        )}
      >
        {attachments && <div className="flex flex-wrap gap-2 px-2 pb-2">{attachments}</div>}
        <div className="flex items-end gap-1">
          <IconButton
            aria-label={onAttach ? 'Attach files' : 'Attach files (coming soon)'}
            onClick={onAttach}
            disabled={!onAttach}
            className="h-9 w-9 rounded-full"
          >
            <Paperclip className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          <textarea
            ref={ref}
            rows={1}
            value={value}
            disabled={disabled}
            aria-label="Message"
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            style={{ lineHeight: `${LINE_HEIGHT}px`, paddingTop: PAD_Y, paddingBottom: PAD_Y }}
            className="min-w-0 flex-1 resize-none bg-transparent px-2 text-[15px] text-text focus-visible:shadow-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition-colors duration-150 hover:bg-primary-strong"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label="Send message"
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-on-primary transition-colors duration-150',
                canSend ? 'bg-send hover:bg-primary' : 'cursor-not-allowed bg-send-disabled',
              )}
            >
              <ArrowUp className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {hint && <p className="mt-2 text-center text-xs text-muted">{hint}</p>}
      <p className="mt-2 text-center text-xs text-muted">
        AI can make mistakes. Check important info.
      </p>
    </div>
  )
})
