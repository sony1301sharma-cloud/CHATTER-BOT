import { useMemo, useState } from 'react'
import { NavLink, useMatch, useNavigate } from 'react-router-dom'
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { Menu } from '@/components/ui/Menu'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { useConversations, useDeleteConversation, useRenameConversation } from '@/hooks/queries'
import { groupConversations } from '@/lib/dates'
import { cn } from '@/lib/cn'
import type { ConversationSummary } from '@/types/api'

function Skeleton() {
  return (
    <div className="space-y-2 px-1 pt-2" aria-busy="true" aria-label="Loading conversations">
      {[70, 55, 80, 60, 45].map((w, i) => (
        <div
          key={i}
          className="h-10 animate-pulse rounded-xl bg-hover"
          style={{ width: `${w}%` }}
        />
      ))}
    </div>
  )
}

interface RowProps {
  convo: ConversationSummary
  onDelete: (c: ConversationSummary) => void
}

function Row({ convo, onDelete }: RowProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const rename = useRenameConversation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(convo.title)

  const commit = () => {
    const title = draft.trim()
    setEditing(false)
    if (title && title !== convo.title) rename.mutate({ id: convo.id, title })
  }

  if (editing) {
    return (
      <li className="h-10">
        <input
          autoFocus
          aria-label="Conversation title"
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') {
              e.stopPropagation()
              setEditing(false)
              setDraft(convo.title)
            }
          }}
          className="h-10 w-full rounded-xl border border-primary bg-surface px-3 text-sm text-text"
        />
      </li>
    )
  }

  return (
    <li className={cn('group relative', menuOpen && 'z-20')}>
      <NavLink
        to={`/c/${convo.id}`}
        className={({ isActive }) =>
          cn(
            'flex h-10 items-center rounded-xl pl-3 pr-9 text-sm transition-colors duration-150 ease-out',
            isActive ? 'bg-active text-text' : 'text-muted hover:bg-hover',
          )
        }
      >
        <span className="truncate">{convo.title || 'New chat'}</span>
      </NavLink>
      <span
        className={cn(
          'absolute right-1 top-1/2 -translate-y-1/2 transition-opacity duration-150',
          menuOpen
            ? 'opacity-100'
            : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        <Menu
          portal
          label={`Actions for ${convo.title}`}
          onOpenChange={setMenuOpen}
          items={[
            {
              label: 'Rename',
              icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
              onSelect: () => {
                setDraft(convo.title)
                setEditing(true)
              },
            },
            {
              label: 'Delete',
              icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
              danger: true,
              onSelect: () => onDelete(convo),
            },
          ]}
          trigger={(p) => (
            <button
              {...p}
              type="button"
              aria-label={`Actions for ${convo.title}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-active hover:text-text"
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        />
      </span>
    </li>
  )
}

export function ConversationList() {
  const { data, isPending, isError, hasNextPage, fetchNextPage, isFetchingNextPage, refetch } =
    useConversations()
  const del = useDeleteConversation()
  const navigate = useNavigate()
  const current = useMatch('/c/:conversationId')
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null)

  const groups = useMemo(
    () => groupConversations(data?.pages.flatMap((p) => p.items) ?? []),
    [data],
  )

  if (isPending) return <Skeleton />
  if (isError)
    return (
      <div className="px-2 py-3 text-sm text-muted">
        Could not load conversations.{' '}
        <button className="text-primary underline" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    )
  if (!groups.length) return <p className="px-3 py-3 text-sm text-muted">No conversations yet.</p>

  const confirmDelete = () => {
    if (!toDelete) return
    const id = toDelete.id
    setToDelete(null)
    del.mutate(id, {
      onSuccess: () => {
        if (current?.params.conversationId === id) navigate('/', { replace: true })
      },
    })
  }

  return (
    <>
      {groups.map((g) => (
        <section key={g.label} className="mb-3" aria-label={g.label}>
          <h3 className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted">
            {g.label}
          </h3>
          <ul className="space-y-0.5">
            {g.items.map((c) => (
              <Row key={c.id} convo={c} onDelete={setToDelete} />
            ))}
          </ul>
        </section>
      ))}
      {hasNextPage && (
        <button
          type="button"
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mb-2 w-full rounded-xl py-2 text-sm text-muted hover:bg-hover"
        >
          {isFetchingNextPage ? 'Loading…' : 'Show more'}
        </button>
      )}
      <Dialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="Delete conversation?"
        description={`“${toDelete?.title ?? ''}” and its messages will be permanently deleted.`}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setToDelete(null)} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirmDelete}>
            Delete
          </Button>
        </div>
      </Dialog>
    </>
  )
}
