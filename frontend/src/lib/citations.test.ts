import { describe, expect, it } from 'vitest'
import { remarkCitations, splitCitations } from './citations'

describe('citations', () => {
  it('splits [1][2] and [10] into citation nodes', () => {
    const parts = splitCitations('A [1][2] and [10].')
    const cites = parts?.filter((p) => p.type === 'citation').map((p) => p.data?.hProperties?.n)
    expect(cites).toEqual([1, 2, 10])
  })

  it('returns null when there are no markers', () => {
    expect(splitCitations('nothing here [x]')).toBeNull()
  })

  it('leaves code and inline code untouched', () => {
    const tree = {
      type: 'root',
      children: [
        { type: 'code', value: 'a[1]' },
        {
          type: 'paragraph',
          children: [
            { type: 'inlineCode', value: 'x[2]' },
            { type: 'text', value: ' y[3]' },
          ],
        },
      ],
    }
    remarkCitations()(tree)
    const para = tree.children[1] as { children: { type: string; value?: string }[] }
    expect(tree.children[0]).toEqual({ type: 'code', value: 'a[1]' })
    expect(para.children[0]).toEqual({ type: 'inlineCode', value: 'x[2]' })
    expect(para.children.some((c) => c.type === 'citation')).toBe(true)
  })
})
