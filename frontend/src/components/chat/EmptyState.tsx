const SUGGESTIONS = [
  'Summarize my document',
  'Latest tech news in India',
  'Explain a concept simply',
  "What's today's date?",
]

export function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 pb-16 text-center">
      <h1 className="text-[28px] font-semibold leading-tight text-primary">
        What can I help with?
      </h1>
      <div className="mt-8 grid w-full max-w-[520px] grid-cols-1 gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-xl border border-border bg-surface px-4 py-3 text-left text-sm text-muted transition-colors duration-150 ease-out hover:bg-hover hover:text-text"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}
