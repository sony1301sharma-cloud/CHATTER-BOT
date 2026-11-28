import { describe, expect, it } from 'vitest'
import { highlightItemHtml, needleOf, splitAroundSnippet } from './highlight'

describe('highlight', () => {
  it('normalises whitespace and caps the needle at ~60 chars', () => {
    expect(needleOf('  Hello \n  world  ')).toBe('Hello world')
    expect(needleOf('x'.repeat(200)).length).toBe(60)
  })

  it('marks an item that contains the needle, escaping HTML', () => {
    const html = highlightItemHtml('a <b> Normal   forms end', 'normal forms')
    expect(html).toBe('a &lt;b&gt; <mark class="pdf-mark">Normal   forms</mark> end')
  })

  it('marks item fragments that are part of the needle and leaves others alone', () => {
    const needle = needleOf('Normalisation reduces redundancy in tables')
    expect(highlightItemHtml('reduces redundancy', needle)).toContain('pdf-mark')
    expect(highlightItemHtml('Unrelated text here', needle)).toBe('Unrelated text here')
  })

  it('splits chunk text around the snippet', () => {
    const r = splitAroundSnippet('Intro. The quick  brown fox. Outro.', 'the quick brown fox')
    expect(r).toEqual({ before: 'Intro. ', match: 'The quick  brown fox', after: '. Outro.' })
    expect(splitAroundSnippet('nothing', 'absent')).toBeNull()
  })
})
