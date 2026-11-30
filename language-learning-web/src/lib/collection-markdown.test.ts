import { describe, expect, it } from 'vitest'
import { collectionDocToMarkdown, markdownToCollectionDoc, normalizeCollectionMarkdown } from './collection-markdown'
import { collectionPlainText, parseCollectionDoc, type CollectionDoc } from './collection-document'

describe('collection markdown conversion', () => {
  it('round-trips headings, inline marks, links, lists, quotes and rules', () => {
    const markdown = [
      '# Title',
      '',
      'A **bold** and _italic_ and ~~strike~~ word with a [link](https://example.com).',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '> quoted line',
      '',
      '---',
    ].join('\n')
    const doc = markdownToCollectionDoc(markdown)
    expect(parseCollectionDoc(doc)).not.toBeNull()
    expect(doc.content.some((n) => n.type === 'heading' && n.attrs?.level === 1)).toBe(true)
    expect(doc.content.some((n) => n.type === 'bulletList')).toBe(true)
    expect(doc.content.some((n) => n.type === 'orderedList')).toBe(true)
    expect(doc.content.some((n) => n.type === 'blockquote')).toBe(true)
    expect(doc.content.some((n) => n.type === 'horizontalRule')).toBe(true)

    const paragraph = doc.content.find((n) => n.type === 'paragraph' && n.content?.some((child) => child.text?.includes('bold')))!
    const marks = (paragraph.content ?? []).flatMap((n) => n.marks?.map((m) => m.type) ?? [])
    expect(marks).toEqual(expect.arrayContaining(['bold', 'italic', 'strike', 'link']))

    const backToMarkdown = collectionDocToMarkdown(doc)
    expect(backToMarkdown).toContain('**bold**')
    expect(backToMarkdown).toContain('[link](https://example.com/)')
    expect(backToMarkdown).toContain('- one')
  })

  it('rejects unsafe link protocols while parsing', () => {
    const doc = markdownToCollectionDoc('Click [here](javascript:alert(1)) now.')
    const marks = doc.content[0].content?.flatMap((n) => n.marks ?? []) ?? []
    expect(marks.some((m) => m.type === 'link')).toBe(false)
    expect(doc.content[0].content?.map((n) => n.text).join('')).toContain('[here](javascript:alert(1))')
  })

  it('converts an existing rich-text document to readable markdown', () => {
    const doc: CollectionDoc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Notes' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Plain and ', }, { type: 'text', text: 'bold', marks: [{ type: 'bold' }] }] },
      ],
    }
    expect(collectionDocToMarkdown(doc)).toBe('## Notes\n\nPlain and **bold**')
  })

  it('escapes markdown-significant characters when exporting plain text', () => {
    const doc: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a*b_c~d[e]' }] }] }
    const markdown = collectionDocToMarkdown(doc)
    const reparsed = markdownToCollectionDoc(markdown)
    expect(reparsed.content[0].content?.map((n) => n.text).join('')).toBe('a*b_c~d[e]')
  })

  it('collapses runs of blank lines into a single empty paragraph', () => {
    const doc = markdownToCollectionDoc('First block\n\n\n\n\nSecond block')
    const emptyParagraphs = doc.content.filter((n) => n.type === 'paragraph' && !n.content?.length)
    expect(emptyParagraphs).toHaveLength(1)
    expect(doc.content.map((n) => n.content?.map((c) => c.text).join(''))).toEqual(['First block', undefined, 'Second block'])
  })

  it('parses nested formatting and keeps translations with their list items across mode switches', () => {
    const markdown = '## 例句对比\n\n- **concurrent _connections_**\n  这个服务器用单个线程处理连接。\n  - nested explanation\n- **parallel** work'
    const doc = markdownToCollectionDoc(markdown)
    expect(parseCollectionDoc(doc)).toEqual(doc)
    const list = doc.content.find((node) => node.type === 'bulletList')!
    expect(list.content).toHaveLength(2)
    const first = list.content![0]
    expect(first.content![0].content!.find((node) => node.text === 'connections')?.marks).toEqual([{ type: 'bold' }, { type: 'italic' }])
    expect(collectionPlainText({ type: 'doc', content: [first.content![0]] })).toContain('\n这个服务器用单个线程处理连接。')
    expect(first.content![1].type).toBe('bulletList')
    expect(markdownToCollectionDoc(collectionDocToMarkdown(doc))).toEqual(doc)
  })

  it('does not turn escaped emphasis or literal block markers into formatting when switching modes', () => {
    const doc: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '## Literal heading\n- Literal list\n**literal bold** and a_b_c' }] }] }
    const reparsed = markdownToCollectionDoc(collectionDocToMarkdown(doc))
    expect(collectionPlainText(reparsed)).toBe(collectionPlainText(doc))
    expect(reparsed.content).toHaveLength(1)
    expect(reparsed.content[0].content!.every((node) => !node.marks?.length)).toBe(true)
  })

  it('preserves literal HTML and formats code without interpreting its Markdown delimiters', () => {
    const markdown = '## Notes\n\n<script>alert(1)</script>\n\n**safe** <img src=x onerror=bad()> and `code`\n\n```js\n**literal code**\n```'
    const doc = markdownToCollectionDoc(markdown)
    expect(parseCollectionDoc(doc)).not.toBeNull()
    expect(collectionPlainText(doc)).toContain('<script>alert(1)</script>')
    expect(collectionPlainText(doc)).toContain('<img src=x onerror=bad()> and code')
    expect(doc.content.find((node) => node.type === 'codeBlock')).toEqual({ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: '**literal code**' }] })
  })

  it('normalizes old plain-text Markdown without changing the stored document or existing rich formatting', () => {
    const stored: CollectionDoc = { type: 'doc', content: '## 例句对比\n\n- **concurrent**（并发）\n- **parallel**（并行）'.split('\n').map((text) => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })) }
    const original = JSON.stringify(stored)
    const normalized = normalizeCollectionMarkdown(stored)
    expect(normalized.content.map((node) => node.type)).toEqual(['heading', 'bulletList'])
    expect(JSON.stringify(stored)).toBe(original)
    const rich: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '**keep my highlight**', marks: [{ type: 'highlight', attrs: { color: '#fff3d6' } }] }] }] }
    expect(normalizeCollectionMarkdown(rich)).toBe(rich)
    const plain: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A literal sentence.' }] }] }
    expect(normalizeCollectionMarkdown(plain)).toBe(plain)
  })
})
