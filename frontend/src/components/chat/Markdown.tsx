import { isValidElement, memo, useMemo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CodeBlock } from './CodeBlock'
import { remarkCitations } from '@/lib/citations'
import { cn } from '@/lib/cn'

interface Props {
  content: string
  /** Show a blinking caret after the last block. */
  streaming?: boolean
  /**
   * Phase 5 hook: when provided, `[n]` markers are turned into `cite` elements and rendered
   * with this function (e.g. a CitationChip). When omitted, markers stay plain text.
   */
  renderCitation?: (n: number) => ReactNode
}

function MarkdownImpl({ content, streaming = false, renderCitation }: Props) {
  const components = useMemo<Components>(() => {
    const c: Components = {
      a: ({ node, ...props }) => {
        void node
        return <a {...props} target="_blank" rel="noopener noreferrer" />
      },
      table: ({ node, ...props }) => {
        void node
        return (
          <div className="table-wrap">
            <table {...props} />
          </div>
        )
      },
      pre: ({ node, children }) => {
        void node
        const child = isValidElement<{ className?: string; children?: ReactNode }>(children)
          ? children
          : null
        const lang = /language-([\w-]+)/.exec(child?.props.className ?? '')?.[1]
        return <CodeBlock language={lang}>{child ?? children}</CodeBlock>
      },
    }
    if (renderCitation) {
      ;(c as Record<string, unknown>).cite = (props: { n?: number }) =>
        props.n !== undefined ? renderCitation(Number(props.n)) : null
    }
    return c
  }, [renderCitation])

  const remarkPlugins = useMemo(
    () => (renderCitation ? [remarkGfm, remarkCitations] : [remarkGfm]),
    [renderCitation],
  )

  return (
    <div className={cn('md break-words', streaming && 'md-streaming')}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

export const Markdown = memo(MarkdownImpl)
