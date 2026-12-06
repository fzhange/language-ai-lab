// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { CollectionEditor } from './CollectionEditor'
import { parseCollectionDoc, type CollectionDoc, type CollectionNode } from '../lib/collection-document'

beforeAll(() => {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null } as unknown as DOMRectList)
  Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0 } as DOMRect)
})
afterEach(cleanup)

// 编辑器默认进入 Markdown 页签，需要操作富文本时统一切换。
const openRich = () => userEvent.click(screen.getByRole('tab', { name: '富文本' }))

describe('collection editor', () => {
  it('opens in Markdown mode and still offers the rich-text view', async () => {
    render(<CollectionEditor initialDoc={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }] }} onChange={vi.fn()} />)
    expect(screen.getByRole('tab', { name: 'Markdown' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: '收藏内容（Markdown）' })).toHaveValue('Start')
    expect(screen.queryByText(/Markdown 无法表示它们/)).toBeNull()
    await openRich()
    expect(screen.getByRole('tab', { name: '富文本' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: '收藏内容' })).toHaveTextContent('Start')
  })

  it.each([{ label: 'Enter', shiftKey: false }, { label: 'Shift+Enter', shiftKey: true }])('inserts a new paragraph at the caret with $label', async ({ shiftKey }) => {
    const onChange = vi.fn()
    const doc: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A sentence' }] }] }
    render(<CollectionEditor initialDoc={doc} onChange={onChange} />)
    await openRich()
    fireEvent.keyDown(screen.getByRole('textbox', { name: '收藏内容' }), { key: 'Enter', code: 'Enter', shiftKey })
    await waitFor(() => expect(onChange.mock.lastCall?.[1]).toBe('\nA sentence'))
  })

  it('does not change its document during composition or while disabled', async () => {
    const onChange = vi.fn()
    const doc: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ready' }] }] }
    const view = render(<CollectionEditor initialDoc={doc} onChange={onChange} />)
    await openRich()
    fireEvent(screen.getByRole('textbox', { name: '收藏内容' }), new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }))
    expect(screen.getByRole('textbox', { name: '收藏内容' })).toHaveTextContent('Ready')
    expect(onChange.mock.calls.every((call) => call[1] === 'Ready')).toBe(true)
    onChange.mockClear()
    view.rerender(<CollectionEditor initialDoc={doc} onChange={onChange} disabled />)
    fireEvent.keyDown(screen.getByRole('textbox', { name: '收藏内容' }), { key: 'Enter', code: 'Enter' })
    expect(screen.getByRole('textbox', { name: '收藏内容' })).toHaveTextContent('Ready')
    expect(onChange.mock.calls.every((call) => call[1] === 'Ready')).toBe(true)
  })

  it('pastes HTML as literal plain text while preserving line breaks', async () => {
    const onChange = vi.fn()
    render(<CollectionEditor initialDoc={null} onChange={onChange} />)
    await openRich()
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    fireEvent.paste(editor, { clipboardData: { getData: (format: string) => format === 'text/plain' ? '<script>alert(1)</script>\nSecond line' : '<img onerror="bad()">' } })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(onChange.mock.lastCall?.[1]).toBe('<script>alert(1)</script>\nSecond line')
    expect(editor.querySelector('script')).toBeNull()
    expect(editor.textContent).toContain('<script>alert(1)</script>')
  })

  it('inserts a single pasted line in place without interpreting HTML or adding paragraphs', async () => {
    const onChange = vi.fn()
    render(<CollectionEditor initialDoc={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] }} onChange={onChange} />)
    await openRich()
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    fireEvent.paste(editor, { clipboardData: { getData: () => '<b>safe</b>' } })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(onChange.mock.lastCall?.[1]).toContain('<b>safe</b>')
    expect(onChange.mock.lastCall?.[0].content).toHaveLength(1)
    expect(editor.querySelector('b')).toBeNull()
  })

  it('pastes Markdown with headings, bold words and list context, then reopens the saved rich document', async () => {
    const onChange = vi.fn()
    const mounted = render(<CollectionEditor initialDoc={null} onChange={onChange} />)
    await openRich()
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    const markdown = '## 例句对比\n\n- **concurrent** connections\n  单线程也可以处理并发连接。\n- **parallel** work\n\n> **小结**：关注时间与执行方式。'
    fireEvent.paste(editor, { clipboardData: { getData: (format: string) => format === 'text/plain' ? markdown : '<script>bad()</script>' } })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(editor.querySelector('h2')).toHaveTextContent('例句对比')
    expect(editor.querySelectorAll('ul > li')).toHaveLength(2)
    expect(editor.querySelector('li')).toHaveTextContent('单线程也可以处理并发连接。')
    expect(editor.querySelector('strong')).toHaveTextContent('concurrent')
    expect(editor.querySelector('blockquote')).toHaveTextContent('小结')
    expect(editor.querySelector('script')).toBeNull()
    const saved = onChange.mock.lastCall![0] as CollectionDoc
    expect(parseCollectionDoc(saved)).toEqual(saved)
    mounted.unmount()
    render(<CollectionEditor initialDoc={JSON.parse(JSON.stringify(saved))} onChange={vi.fn()} />)
    await openRich()
    const reopened = screen.getByRole('textbox', { name: '收藏内容' })
    expect(reopened.querySelector('h2')).toHaveTextContent('例句对比')
    expect(reopened.querySelectorAll('strong')).toHaveLength(3)
  })

  it('shows white as the default background with an explicit white choice and an empty editor hint', async () => {
    render(<CollectionEditor initialDoc={null} onChange={vi.fn()} />)
    await openRich()
    const white = screen.getByRole('button', { name: '背景颜色 白色' })
    expect(white).toHaveAttribute('aria-pressed', 'true')
    expect(white).toHaveStyle({ backgroundColor: '#ffffff' })
    expect(screen.getByText(/粘贴或输入想收藏的文字/)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '文字颜色' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '背景颜色' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '收藏内容' })).toHaveClass('min-h-full')
  })

  it('uses clean swatches for the current writing palette', async () => {
    render(<CollectionEditor initialDoc={null} onChange={vi.fn()} />)
    await openRich()
    const expected = [
      ['文字颜色 墨色', '#1e293b'],
      ['文字颜色 蓝色', '#2563eb'],
      ['文字颜色 莓红', '#be123c'],
      ['文字颜色 绿色', '#15803d'],
    ] as const
    for (const [name, color] of expected) {
      const button = screen.getByRole('button', { name })
      expect(button).not.toHaveTextContent('A')
      expect(button.querySelector('span')).toHaveStyle({ backgroundColor: color })
    }
  })

  it('warns that colors and highlights are lost when a colored note opens in Markdown mode', () => {
    const colored: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Select ', marks: [{ type: 'textStyle', attrs: { color: '#2563eb' } }] },
      { type: 'text', text: 'this', marks: [{ type: 'highlight', attrs: { color: '#fef08a' } }] },
    ] }] }
    render(<CollectionEditor initialDoc={colored} onChange={vi.fn()} />)
    expect(screen.getByText(/Markdown 无法表示它们/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '收藏内容（Markdown）' })).toHaveValue('Select this')
  })

  it('loads stored selected-word formatting and exposes accessible palette controls', async () => {
    const colored: CollectionDoc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Select ', marks: [{ type: 'textStyle', attrs: { color: '#2563eb' } }] },
      { type: 'text', text: 'this', marks: [{ type: 'highlight', attrs: { color: '#fef08a' } }] },
      { type: 'text', text: ' text' },
    ] }] }
    render(<CollectionEditor initialDoc={colored} onChange={vi.fn()} />)
    await openRich()
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    expect(editor).toHaveTextContent('Select this text')
    expect(editor.querySelector('span[style*="color"]')?.textContent).toBe('Select ')
    expect(editor.querySelector('mark')).toHaveTextContent('this')
    expect(screen.getByRole('button', { name: '文字颜色 蓝色' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '背景颜色 黄色' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '清除选中格式' })).toBeInTheDocument()
  })

  it.each(['bulletList', 'orderedList'] as const)('keeps four levels of %s valid after editing and reopening', async (kind) => {
    const onChange = vi.fn()
    let list: CollectionNode | undefined
    for (let level = 4; level >= 1; level--) {
      list = { type: kind, content: [{ type: 'listItem', content: [
        { type: 'paragraph', content: [{ type: 'text', text: `Level ${level}` }] },
        ...(list ? [list] : []),
      ] }] }
    }
    const mounted = render(<CollectionEditor initialDoc={{ type: 'doc', content: [list!] }} onChange={onChange} />)
    await openRich()
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    const selector = kind === 'bulletList' ? 'ul ul ul ul' : 'ol ol ol ol'
    expect(editor.querySelector(selector)).toHaveTextContent('Level 4')
    fireEvent.paste(editor, { clipboardData: { getData: () => 'Edited ' } })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const [doc, text] = onChange.mock.lastCall as [CollectionDoc | null, string]
    expect(doc).not.toBeNull()
    expect(parseCollectionDoc(doc)).toEqual(doc)
    expect(text).toBe('Edited Level 1\nLevel 2\nLevel 3\nLevel 4')

    mounted.unmount()
    render(<CollectionEditor initialDoc={JSON.parse(JSON.stringify(doc))} onChange={vi.fn()} />)
    await openRich()
    const reopened = screen.getByRole('textbox', { name: '收藏内容' })
    expect(reopened).toHaveTextContent('Edited Level 1')
    expect(reopened.querySelector(selector)).toHaveTextContent('Level 4')
  })

  it('edits Markdown text by default and syncs the parsed document', async () => {
    const onChange = vi.fn()
    const doc: CollectionDoc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] }] }
    render(<CollectionEditor initialDoc={doc} onChange={onChange} />)
    const markdown = screen.getByRole('textbox', { name: '收藏内容（Markdown）' })
    expect(markdown).toHaveValue('## Title')
    await userEvent.type(markdown, '\n\nMore **bold** text')
    await waitFor(() => expect(onChange.mock.lastCall?.[1]).toContain('More bold text'))
    const latestDoc = onChange.mock.lastCall?.[0] as CollectionDoc
    const boldNode = latestDoc.content.flatMap((n) => n.content ?? []).find((n) => n.marks?.some((m) => m.type === 'bold'))
    expect(boldNode?.text).toBe('bold')
  })

  it('round-trips an edit back to the rich-text tab', async () => {
    const onChange = vi.fn()
    render(<CollectionEditor initialDoc={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }] }} onChange={onChange} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Markdown' }))
    const markdown = screen.getByRole('textbox', { name: '收藏内容（Markdown）' })
    fireEvent.change(markdown, { target: { value: '# Heading\n\nBody text' } })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    await userEvent.click(screen.getByRole('tab', { name: '富文本' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Heading')
    expect(screen.getByRole('textbox', { name: '收藏内容' })).toHaveTextContent('Body text')
  })

  it('keeps inline and fenced code intact through both editing modes and a literal paste inside code', async () => {
    const onChange = vi.fn()
    render(<CollectionEditor initialDoc={null} onChange={onChange} />)
    const markdown = '**`concurrent`** connections\n\n```js\n<script>literal()</script>\n```'
    fireEvent.change(screen.getByRole('textbox', { name: '收藏内容（Markdown）' }), { target: { value: markdown } })
    await userEvent.click(screen.getByRole('tab', { name: '富文本' }))
    const editor = screen.getByRole('textbox', { name: '收藏内容' })
    expect(editor.querySelector('strong code, code strong')).toHaveTextContent('concurrent')
    expect(editor.querySelector('pre code')).toHaveTextContent('<script>literal()</script>')
    expect(editor.querySelector('script')).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: 'Markdown' }))
    expect(screen.getByRole('textbox', { name: '收藏内容（Markdown）' })).toHaveValue(markdown)
    cleanup()
    render(<CollectionEditor initialDoc={{ type: 'doc', content: [{ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'existing' }] }] }} onChange={onChange} />)
    await openRich()
    fireEvent.paste(screen.getByRole('textbox', { name: '收藏内容' }), { clipboardData: { getData: () => '**literal**\n## still code\n' } })
    await waitFor(() => expect(onChange.mock.lastCall![1]).toBe('**literal**\n## still code\nexisting'))
    expect(parseCollectionDoc(onChange.mock.lastCall![0])).not.toBeNull()
    expect(onChange.mock.lastCall![0].content).toHaveLength(1)
  })
})
