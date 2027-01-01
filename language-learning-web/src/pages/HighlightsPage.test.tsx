// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('botkin', () => ({ Bot: () => null }))
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'

import type { HighlightRow } from '../lib/supabase'

const db = vi.hoisted(() => ({
  rows: [] as HighlightRow[], ranges: [] as number[][],
  updates: [] as Record<string, string>[], filters: [] as [string, string][], tables: [] as string[],
  lastUpdate: null as Record<string, string> | null,
  remove: vi.fn(), save: vi.fn(),
}))
const auth = vi.hoisted(() => ({ user: { id: 'reader' }, supabaseReady: true }))
vi.mock('../lib/auth', () => ({ useAuth: () => auth }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      db.tables.push(table)
      const query = {
        select: () => query,
        is: () => query,
        order: () => query,
        update: (values: Record<string, string>) => { db.updates.push(values); db.lastUpdate = values; return query },
        eq: (column: string, value: string) => { db.filters.push([column, value]); return query },
        maybeSingle: () => db.lastUpdate && 'deleted_at' in db.lastUpdate ? db.remove() : db.save(),
        range: (start: number, end: number) => {
          db.ranges.push([start, end])
          return Promise.resolve({ data: db.rows.slice(start, end + 1), error: null })
        },
      }
      return query
    },
  },
}))

import { HighlightsPage } from './HighlightsPage'

function highlight(id: string, createdAt: string | undefined, overrides: Partial<HighlightRow> = {}): HighlightRow {
  return { id, user_id: 'reader', page_url: `https://example.org/${id}`, page_title: `Source ${id}`, exact: id,
    color: 'yellow', prefix: '', suffix: '', note: '', insight: '', created_at: createdAt, ...overrides }
}

function week(key: string) {
  return within(screen.getByRole('region', { name: '高亮周分类' })).getByRole('button', { name: new RegExp(`^${key}，`) })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 25, 12))
  db.rows = [highlight('Current phrase', '2026-11-25T12:00:00', { note: 'Why this wording fits.', insight: 'My understanding.' })]
  db.ranges.length = 0
  db.updates.length = 0
  db.filters.length = 0
  db.tables.length = 0
  db.lastUpdate = null
  db.remove.mockReset().mockResolvedValue({ data: { id: 'Current phrase' }, error: null })
  db.save.mockReset().mockResolvedValue({ data: { id: 'Current phrase' }, error: null })
  auth.user = { id: 'reader' }
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs() })

describe('highlight removal', () => {
  it('previews the selected highlight and cancels without changing its notes or sending an update', async () => {
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '删除高亮：Current phrase' }))
    const dialog = screen.getByRole('alertdialog', { name: '删除这条高亮？' })
    expect(within(dialog).getByText('Current phrase')).toBeInTheDocument()
    expect(dialog).toHaveAccessibleDescription('这条高亮及其笔记、心得将从高亮列表中移除，并同步到插件。')
    expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus()
    await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('searchbox', { name: '搜索高亮' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(db.updates).toEqual([])
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('Why this wording fits.')).toBeInTheDocument()
    expect(screen.getByText('My understanding.')).toBeInTheDocument()
  })

  it.each(['按周期', '按网址', '按标题', '按时间', '高亮频次'])('removes only the selected record from %s and updates the archive counts', async (tab) => {
    db.rows.push(highlight('Another phrase', '2026-11-25T12:00:00'))
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('tab', { name: tab }))
    if (tab === '高亮频次') await userEvent.click(screen.getByRole('button', { name: /^[0-9]+ Current phrase/ }))
    await userEvent.click(screen.getByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.click(screen.getByRole('button', { name: '确认删除' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
    expect(screen.queryByText('Why this wording fits.')).toBeNull()
    expect(db.tables).toEqual(['whw_highlights', 'whw_highlights'])
    expect(db.updates).toEqual([{ deleted_at: new Date().toISOString() }])
    expect(db.filters).toEqual([['id', 'Current phrase'], ['user_id', 'reader']])
    expect(db.remove).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('tab', { name: '按周期' }))
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，1 条')
    expect(screen.getByText('Another phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(1)
  })

  it('updates frequency and search counts while keeping another occurrence of the same text', async () => {
    db.rows.push(highlight('Another occurrence', '2026-11-22T12:00:00', { exact: 'Current phrase' }))
    render(<HighlightsPage />)
    await userEvent.type(await screen.findByRole('searchbox', { name: '搜索高亮' }), 'current')
    await userEvent.click(screen.getByRole('tab', { name: '高亮频次' }))
    await userEvent.click(screen.getByRole('button', { name: /^1 Current phrase/ }))
    const currentRecord = screen.getByText('Source Current phrase').parentElement!.parentElement!
    await userEvent.click(within(currentRecord).getByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.click(screen.getByRole('button', { name: '确认删除' }))
    expect(screen.getByText('找到 1 条')).toBeInTheDocument()
    expect(screen.getByText('1 次')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^1 Current phrase/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Source Another occurrence')).toBeInTheDocument()
    expect(screen.queryByText('Source Current phrase')).toBeNull()
    expect(screen.getByRole('searchbox', { name: '搜索高亮' })).toHaveValue('current')
  })

  it.each(['server', 'missing', 'network'])('keeps the highlight and allows a retry after a %s failure', async (failure) => {
    if (failure === 'network') db.remove.mockRejectedValueOnce(new Error('网络连接失败'))
    else db.remove.mockResolvedValueOnce({ data: null, error: failure === 'server' ? { message: '没有更新权限' } : null })
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.click(screen.getByRole('button', { name: '确认删除' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(failure === 'network' ? '网络连接失败' : failure === 'server' ? '没有更新权限' : '未能删除这条高亮，请刷新后重试。')
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('Why this wording fits.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认删除' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: '确认删除' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText('你的收藏从这里开始')).toBeInTheDocument()
  })

  it('keeps the record visible and blocks duplicate requests and dismissal while deletion is pending', async () => {
    let finish!: (result: { data: { id: string }; error: null }) => void
    db.remove.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.dblClick(screen.getByRole('button', { name: '确认删除' }))
    expect(screen.getByRole('button', { name: '正在删除…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled()
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(db.remove).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ data: { id: 'Current phrase' }, error: null }) })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText('你的收藏从这里开始')).toBeInTheDocument()
  })

  it('ignores a pending deletion after switching accounts', async () => {
    let finish!: (result: { data: { id: string }; error: null }) => void
    db.remove.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const view = render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '删除高亮：Current phrase' }))
    await userEvent.click(screen.getByRole('button', { name: '确认删除' }))
    auth.user = { id: 'another-reader' }
    db.rows = [highlight('Current phrase', '2026-11-25T12:00:00', { user_id: 'another-reader', exact: 'Another reader phrase' })]
    view.rerender(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '删除高亮：Another reader phrase' }))
    await act(async () => { finish({ data: { id: 'Current phrase' }, error: null }) })
    expect(screen.getByText('Another reader phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认删除' })).toBeEnabled()
  })
})

describe('highlight editing', () => {
  it('prefills the note, insight and color and cancels without sending an update', async () => {
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '编辑高亮：Current phrase' }))
    const dialog = screen.getByRole('dialog', { name: '编辑高亮' })
    expect(dialog).toHaveAccessibleDescription('修改这条高亮的笔记、心得与颜色，保存后同步到插件。')
    expect(within(dialog).getByRole('textbox', { name: '笔记' })).toHaveValue('Why this wording fits.')
    expect(within(dialog).getByRole('textbox', { name: '心得' })).toHaveValue('My understanding.')
    expect(within(dialog).getByRole('button', { name: '高亮颜色：黄' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).getByRole('button', { name: '高亮颜色：蓝' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(screen.getByRole('searchbox', { name: '搜索高亮' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: '编辑高亮：Current phrase' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(db.updates).toEqual([])
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
  })

  it.each(['按周期', '按网址', '按标题', '按时间', '高亮频次'])('saves note, insight and color from %s and updates every view', async (tab) => {
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('tab', { name: tab }))
    if (tab === '高亮频次') await userEvent.click(screen.getByRole('button', { name: /^[0-9]+ Current phrase/ }))
    await userEvent.click(screen.getByRole('button', { name: '编辑高亮：Current phrase' }))
    const dialog = screen.getByRole('dialog', { name: '编辑高亮' })
    const note = within(dialog).getByRole('textbox', { name: '笔记' })
    const insight = within(dialog).getByRole('textbox', { name: '心得' })
    await userEvent.clear(note)
    await userEvent.type(note, 'New note')
    await userEvent.clear(insight)
    await userEvent.type(insight, 'New insight')
    await userEvent.click(within(dialog).getByRole('button', { name: '高亮颜色：蓝' }))
    expect(within(dialog).getByRole('button', { name: '高亮颜色：蓝' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(db.updates).toEqual([{ note: 'New note', insight: 'New insight', color: 'blue', updated_at: new Date().toISOString() }])
    expect(db.filters).toEqual([['id', 'Current phrase'], ['user_id', 'reader']])
    expect(db.tables).toEqual(['whw_highlights', 'whw_highlights'])
    expect(screen.getByText('New note')).toBeInTheDocument()
    expect(screen.getByText('New insight')).toBeInTheDocument()
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toHaveStyle({ backgroundColor: '#a6d3f7' })
    await userEvent.click(screen.getByRole('tab', { name: tab === '按周期' ? '按网址' : '按周期' }))
    expect(screen.getByText('New note')).toBeInTheDocument()
    expect(screen.getByText('New insight')).toBeInTheDocument()
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toHaveStyle({ backgroundColor: '#a6d3f7' })
  })

  it('saves with Ctrl+Enter and keeps the updated content in the frequency view', async () => {
    db.rows.push(highlight('Another occurrence', '2026-11-22T12:00:00', { exact: 'Current phrase' }))
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('tab', { name: '高亮频次' }))
    await userEvent.click(screen.getByRole('button', { name: /^1 Current phrase/ }))
    const currentRecord = screen.getByText('Source Current phrase').parentElement!.parentElement!
    await userEvent.click(within(currentRecord).getByRole('button', { name: '编辑高亮：Current phrase' }))
    const dialog = screen.getByRole('dialog', { name: '编辑高亮' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: '笔记' }), ' — clarified')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(db.updates).toEqual([{ note: 'Why this wording fits. — clarified', insight: 'My understanding.', color: 'yellow', updated_at: new Date().toISOString() }])
    expect(within(currentRecord).getByText('Why this wording fits. — clarified')).toBeInTheDocument()
    const otherRecord = screen.getByText('Source Another occurrence').parentElement!.parentElement!
    expect(within(otherRecord).queryByText('Why this wording fits. — clarified')).toBeNull()
    expect(screen.getByText('Source Another occurrence')).toBeInTheDocument()
  })

  it.each(['server', 'missing', 'network'])('keeps the edit dialog open and allows a retry after a %s failure', async (failure) => {
    if (failure === 'network') db.save.mockRejectedValueOnce(new Error('网络连接失败'))
    else db.save.mockResolvedValueOnce({ data: null, error: failure === 'server' ? { message: '没有更新权限' } : null })
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '编辑高亮：Current phrase' }))
    const dialog = screen.getByRole('dialog', { name: '编辑高亮' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: '笔记' }), ' retry')
    await userEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(failure === 'network' ? '网络连接失败' : failure === 'server' ? '没有更新权限' : '未能保存这条高亮，请刷新后重试。')
    expect(screen.getByRole('dialog', { name: '编辑高亮' })).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: '笔记' })).toHaveValue('Why this wording fits. retry')
    expect(screen.getByText('Why this wording fits.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '保存' })).toBeEnabled()
    await userEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(screen.getByText('Why this wording fits. retry')).toBeInTheDocument()
  })

  it('blocks duplicate saves and dismissal while an edit is pending', async () => {
    let finish!: (result: { data: { id: string }; error: null }) => void
    db.save.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '编辑高亮：Current phrase' }))
    const dialog = screen.getByRole('dialog', { name: '编辑高亮' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: '笔记' }), ' pending')
    await userEvent.dblClick(within(dialog).getByRole('button', { name: '保存' }))
    expect(within(dialog).getByRole('button', { name: '正在保存…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: '取消' })).toBeDisabled()
    expect(within(dialog).getByRole('textbox', { name: '笔记' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: '编辑高亮' })).toBeInTheDocument()
    expect(db.save).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ data: { id: 'Current phrase' }, error: null }) })
    expect(screen.queryByRole('dialog', { name: '编辑高亮' })).toBeNull()
    expect(screen.getByText('Why this wording fits. pending')).toBeInTheDocument()
  })
})

describe('highlight period archive', () => {
  it('opens the current week and keeps its highlights, notes, insights and original sources readable', async () => {
    render(<HighlightsPage />)
    expect(await screen.findByRole('tab', { name: '按周期' })).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByRole('group', { name: '查看范围' })).getByRole('button', { name: '按周' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: '2026M11W5' })).toBeInTheDocument()
    expect(week('2026M11W5')).toHaveAttribute('aria-pressed', 'true')
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，1 条')
    const panel = screen.getByRole('tabpanel')
    expect(within(panel).getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(within(panel).getByText('Why this wording fits.')).toBeInTheDocument()
    expect(within(panel).getByText('My understanding.')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: '来源：Source Current phrase' })).toHaveAttribute('href', 'https://example.org/Current phrase')
  })

  it('uses the same clipped Monday-to-Sunday weeks as collections, with six weeks and exact month boundaries', async () => {
    db.rows = [
      highlight('October ending', '2026-10-31T23:59:59'),
      highlight('Sunday first', '2026-11-01T12:00:00'),
      highlight('Monday second', '2026-11-02T00:00:00'),
      highlight('Sunday second', '2026-11-08T23:59:59'),
      highlight('Sunday fourth', '2026-11-22T23:59:59'),
      highlight('Monday fifth', '2026-11-23T00:00:00'),
      highlight('Sunday fifth', '2026-11-29T23:59:59'),
      highlight('Monday sixth', '2026-11-30T00:00:00'),
      highlight('December beginning', '2026-12-01T00:00:00'),
    ]
    render(<HighlightsPage />)
    await screen.findByRole('region', { name: '高亮周分类' })
    expect(week('2026M11W1')).toHaveAccessibleName('2026M11W1，11 月 1 日至 1 日，1 条')
    expect(week('2026M11W2')).toHaveAccessibleName('2026M11W2，11 月 2 日至 8 日，2 条')
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，2 条')
    expect(week('2026M11W6')).toHaveAccessibleName('2026M11W6，11 月 30 日至 30 日，1 条')
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText('Sunday fourth', { selector: 'mark' })).toBeNull()
    expect(screen.queryByText('December beginning', { selector: 'mark' })).toBeNull()
    await userEvent.click(week('2026M11W2'))
    expect(screen.getByText('Monday second', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('Sunday second', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Monday fifth', { selector: 'mark' })).toBeNull()
  })

  it('keeps zero-highlight weeks selectable and explains an empty week', async () => {
    render(<HighlightsPage />)
    await screen.findByRole('region', { name: '高亮周分类' })
    await userEvent.click(week('2026M11W3'))
    expect(week('2026M11W3')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: '2026M11W3' })).toBeInTheDocument()
    expect(screen.getByText('本周还没有高亮')).toBeInTheDocument()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
  })

  it('navigates months, jumps to another year, crosses December and returns to the current week', async () => {
    db.rows.push(highlight('Old discovery', '2025-12-01T12:00:00'))
    render(<HighlightsPage />)
    await screen.findByRole('region', { name: '高亮周分类' })
    await userEvent.click(screen.getByRole('button', { name: '上个月' }))
    expect(screen.getByRole('button', { name: '选择月份，当前 2026 年 10 月' })).toBeInTheDocument()
    expect(week('2026M10W1')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '选择月份，当前 2026 年 10 月' }))
    const picker = screen.getByRole('dialog', { name: '选择月份' })
    await userEvent.click(within(picker).getByRole('button', { name: '上一年' }))
    expect(within(picker).getByRole('spinbutton', { name: '年份' })).toHaveValue(2025)
    await userEvent.click(within(picker).getByRole('button', { name: '12 月' }))
    expect(screen.queryByRole('dialog', { name: '选择月份' })).toBeNull()
    expect(screen.getByText('Old discovery', { selector: 'mark' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '下个月' }))
    expect(screen.getByRole('button', { name: '选择月份，当前 2026 年 1 月' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '选择月份，当前 2026 年 1 月' }))
    await userEvent.click(screen.getByRole('button', { name: '回到本月' }))
    expect(week('2026M11W5')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Current phrase', { selector: 'mark' })).toBeInTheDocument()
  })

  it('counts search matches in each week and remembers the selected week across all four other views', async () => {
    db.rows.push(
      highlight('Earlier phrase', '2026-11-22T12:00:00', { exact: 'current phrase in context' }),
      highlight('Unmatched', '2026-11-25T12:00:00', { note: 'current phrase' }),
    )
    render(<HighlightsPage />)
    const search = await screen.findByRole('searchbox', { name: '搜索高亮' })
    await userEvent.type(search, 'current phrase')
    expect(screen.getByText('找到 2 条')).toBeInTheDocument()
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，1 条')
    expect(week('2026M11W4')).toHaveAccessibleName('2026M11W4，11 月 16 日至 22 日，1 条')
    await userEvent.click(week('2026M11W3'))
    expect(screen.getByText('本周没有匹配的高亮')).toBeInTheDocument()
    await userEvent.click(week('2026M11W4'))
    expect(screen.getByText('current phrase in context', { selector: 'mark' })).toBeInTheDocument()
    for (const label of ['按网址', '按标题', '按时间', '高亮频次']) {
      await userEvent.click(screen.getByRole('tab', { name: label }))
      expect(search).toHaveValue('current phrase')
      expect(screen.queryByRole('region', { name: '高亮周分类' })).toBeNull()
      expect(screen.queryByText('Unmatched', { selector: 'mark' })).toBeNull()
    }
    await userEvent.click(screen.getByRole('tab', { name: '按周期' }))
    expect(week('2026M11W4')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('current phrase in context', { selector: 'mark' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，2 条')
  })

  it('keeps missing and invalid dates accessible in their own bucket', async () => {
    db.rows.push(highlight('Missing date', undefined), highlight('Invalid date', 'invalid'))
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '未知日期 2' }))
    expect(screen.getByRole('heading', { name: '未知日期的高亮' })).toBeInTheDocument()
    expect(screen.getByText('Missing date', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('Invalid date', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
  })

  it('assigns UTC timestamps using the same local calendar as the existing time view', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    db.rows = [highlight('Sunday evening', '2026-11-23T00:30:00Z'), highlight('Monday morning', '2026-11-23T18:00:00Z')]
    render(<HighlightsPage />)
    await screen.findByRole('region', { name: '高亮周分类' })
    expect(week('2026M11W4')).toHaveAccessibleName('2026M11W4，11 月 16 日至 22 日，1 条')
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，1 条')
    expect(screen.getByText('Monday morning', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Sunday evening', { selector: 'mark' })).toBeNull()
  })

  it('includes records from later database pages in both counts and the selected week', async () => {
    db.rows = [
      ...Array.from({ length: 1000 }, (_, index) => highlight(`Earlier ${index}`, '2026-11-22T12:00:00')),
      highlight('Last page', '2026-11-25T12:00:00'),
    ]
    render(<HighlightsPage />)
    expect(await screen.findByText('Last page', { selector: 'mark' })).toBeInTheDocument()
    expect(week('2026M11W4')).toHaveAccessibleName('2026M11W4，11 月 16 日至 22 日，1000 条')
    expect(week('2026M11W5')).toHaveAccessibleName('2026M11W5，11 月 23 日至 29 日，1 条')
    expect(db.ranges).toEqual([[0, 999], [1000, 1999]])
  })

  it('supports keyboard navigation through the new period tab and existing tabs', async () => {
    render(<HighlightsPage />)
    const weekly = await screen.findByRole('tab', { name: '按周期' })
    weekly.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: '按网址' })).toHaveFocus()
    await userEvent.keyboard('{Home}')
    expect(weekly).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: '高亮频次' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(weekly).toHaveFocus()
    expect(weekly).toHaveAttribute('aria-selected', 'true')
  })

  it('shows the entire selected month grouped by week and opens a week directly', async () => {
    db.rows.push(
      highlight('Early November', '2026-11-02T12:00:00'),
      highlight('Late October', '2026-10-31T12:00:00'),
      highlight('Next month', '2026-12-01T12:00:00'),
      highlight('Unknown', undefined),
    )
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '按月' }))
    expect(screen.getByRole('region', { name: '高亮月分类' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2026 年 11 月' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '第 2 周' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '第 5 周' })).toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText('Late October', { selector: 'mark' })).toBeNull()
    expect(screen.queryByText('Next month', { selector: 'mark' })).toBeNull()
    expect(screen.queryByText('Unknown', { selector: 'mark' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '查看 2026M11W2' }))
    expect(screen.getByRole('button', { name: '按周' })).toHaveAttribute('aria-pressed', 'true')
    expect(week('2026M11W2')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Early November', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
  })

  it('shows the selected year grouped by month, changes years and opens a month directly', async () => {
    db.rows.push(
      highlight('October phrase', '2026-10-31T12:00:00'),
      highlight('Another year', '2025-11-25T12:00:00'),
      highlight('Unknown', undefined),
    )
    render(<HighlightsPage />)
    await userEvent.click(await screen.findByRole('button', { name: '按年' }))
    expect(screen.getByRole('region', { name: '高亮年分类' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2026 年' })).toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: '2026 年 11 月' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2026 年 10 月' })).toBeInTheDocument()
    expect(screen.queryByText('Another year', { selector: 'mark' })).toBeNull()
    expect(screen.queryByText('Unknown', { selector: 'mark' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '上一年' }))
    expect(screen.getByRole('heading', { name: '2025 年' })).toBeInTheDocument()
    expect(screen.getByText('Another year', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '下一年' }))
    await userEvent.click(screen.getByRole('button', { name: '查看 2026 年 10 月' }))
    expect(screen.getByRole('button', { name: '按月' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: '2026 年 10 月' })).toBeInTheDocument()
    expect(screen.getByText('October phrase', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.queryByText('Current phrase', { selector: 'mark' })).toBeNull()
  })

  it('keeps search active across week, month and year and explains an empty period', async () => {
    db.rows.push(highlight('October phrase', '2026-10-31T12:00:00', { exact: 'current thought' }))
    render(<HighlightsPage />)
    const search = await screen.findByRole('searchbox', { name: '搜索高亮' })
    await userEvent.type(search, 'current')
    await userEvent.click(screen.getByRole('button', { name: '按月' }))
    expect(search).toHaveValue('current')
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: '按年' }))
    expect(search).toHaveValue('current')
    expect(within(screen.getByRole('tabpanel')).getAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: '上一年' }))
    expect(screen.getByText('本年没有匹配的高亮')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '按月' }))
    expect(screen.getByText('本月没有匹配的高亮')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(screen.getByText('本月还没有高亮')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '按年' }))
    expect(screen.getByText('本年还没有高亮')).toBeInTheDocument()
  })
})
