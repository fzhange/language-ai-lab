/** 我的高亮页：查看、编辑和删除 Supabase whw_highlights，按周期、网址、标题、日期或高亮频次回顾。 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, Highlighter, Pencil, Search, Trash2, X } from 'lucide-react'
import { AlertDialog, Dialog } from 'radix-ui'

import { MarkdownView } from '../components/MarkdownView'
import { HighlightPeriodNavigation, type HighlightPeriodViewMode } from '../components/HighlightPeriodNavigation'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { useAuth } from '../lib/auth'
import { collectionWeekForDate, collectionWeeksInMonth, formatCollectionWeekRange, parseCollectionWeekKey } from '../lib/collection-weeks'
import { getPluginHighlightStyle, PLUGIN_HIGHLIGHT_COLOR_OPTIONS } from '../lib/highlight-colors'
import { supabase, type HighlightRow } from '../lib/supabase'

type HighlightTab = 'period' | 'url' | 'title' | 'time' | 'frequency'

const TABS: { id: HighlightTab; label: string }[] = [
  { id: 'period', label: '按周期' },
  { id: 'url', label: '按网址' },
  { id: 'title', label: '按标题' },
  { id: 'time', label: '按时间' },
  { id: 'frequency', label: '高亮频次' },
]
const PAGE_SIZE = 1000
const EMPTY_HIGHLIGHTS: HighlightRow[] = []

function dayOf(value?: string): string {
  if (!value) return '未知日期'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '未知日期'
    : date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

function highlightWeekKey(value?: string): string | null {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? collectionWeekForDate(date)?.key ?? null : null
}

export function HighlightsPage() {
  const { user } = useAuth()
  return <HighlightsView key={user?.id ?? 'anonymous'} />
}

function HighlightsView() {
  const { user, supabaseReady } = useAuth()
  const [rows, setRows] = useState<HighlightRow[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<HighlightTab>('period')
  const [viewMode, setViewMode] = useState<HighlightPeriodViewMode>('week')
  const [currentWeek] = useState(() => collectionWeekForDate(new Date()))
  const [period, setPeriod] = useState(() => ({ year: currentWeek.year, month: currentWeek.month, weekKey: currentWeek.key as string | null }))
  const [search, setSearch] = useState('')
  const [expandedSelection, setExpandedSelection] = useState<string | null>(null)
  const [highlightToDelete, setHighlightToDelete] = useState<HighlightRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [highlightToEdit, setHighlightToEdit] = useState<HighlightRow | null>(null)
  const [editNote, setEditNote] = useState('')
  const [editInsight, setEditInsight] = useState('')
  const [editColor, setEditColor] = useState('yellow')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const client = supabase
    if (!client || !user) {
      setLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      const all: HighlightRow[] = []
      for (let start = 0; ; start += PAGE_SIZE) {
        const { data, error } = await client
          .from('whw_highlights')
          .select('*')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(start, start + PAGE_SIZE - 1)
        if (error) throw error
        all.push(...((data as HighlightRow[]) ?? []))
        if (!data || data.length < PAGE_SIZE) break
      }
      if (!cancelled) setRows(all)
    }
    void load()
      .catch((cause: Error) => { if (!cancelled) setError(cause.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [user])

  async function removeHighlight() {
    if (!supabase || !user || !highlightToDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      const { data, error } = await supabase
        .from('whw_highlights')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', highlightToDelete.id)
        .eq('user_id', user.id)
        .select('id')
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) throw new Error('未能删除这条高亮，请刷新后重试。')
      setRows((current) => current.filter((row) => row.id !== highlightToDelete.id))
      setHighlightToDelete(null)
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : '暂时无法删除高亮，请重试。')
    } finally {
      setDeleting(false)
    }
  }

  function openHighlightEditor(item: HighlightRow) {
    setHighlightToEdit(item)
    setEditNote(item.note ?? '')
    setEditInsight(item.insight ?? '')
    setEditColor(item.color)
    setEditError('')
  }

  async function saveHighlightEdit() {
    if (!supabase || !user || !highlightToEdit || saving) return
    setSaving(true)
    setEditError('')
    try {
      const updatedAt = new Date().toISOString()
      const { data, error } = await supabase
        .from('whw_highlights')
        .update({ note: editNote, insight: editInsight, color: editColor, updated_at: updatedAt })
        .eq('id', highlightToEdit.id)
        .eq('user_id', user.id)
        .select('id')
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) throw new Error('未能保存这条高亮，请刷新后重试。')
      setRows((current) => current.map((row) => row.id === highlightToEdit.id
        ? { ...row, note: editNote, insight: editInsight, color: editColor, updated_at: updatedAt }
        : row))
      setHighlightToEdit(null)
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : '暂时无法保存高亮，请重试。')
    } finally {
      setSaving(false)
    }
  }

  const query = search.trim().toLocaleLowerCase()
  const matchingRows = useMemo(() => query
    ? rows.filter((row) => row.exact.toLocaleLowerCase().includes(query))
    : rows, [rows, query])

  const weeklyRows = useMemo(() => {
    const map = new Map<string | null, HighlightRow[]>()
    for (const row of matchingRows) {
      const key = highlightWeekKey(row.created_at)
      const items = map.get(key)
      if (items) items.push(row)
      else map.set(key, [row])
    }
    return map
  }, [matchingRows])
  const weekCounts = useMemo(() => new Map([...weeklyRows].map(([key, items]) => [key, items.length])), [weeklyRows])
  const selectedWeek = period.weekKey ? parseCollectionWeekKey(period.weekKey) : null
  const visibleRows = useMemo(() => {
    if (activeTab !== 'period') return matchingRows
    if (viewMode === 'week') return weeklyRows.get(period.weekKey) ?? EMPTY_HIGHLIGHTS
    const prefix = viewMode === 'month' ? `${period.year}M${period.month}W` : `${period.year}M`
    return matchingRows.filter((row) => highlightWeekKey(row.created_at)?.startsWith(prefix))
  }, [activeTab, viewMode, weeklyRows, matchingRows, period])
  const periodName = viewMode === 'week' ? period.weekKey ? '本周' : '未知日期中' : viewMode === 'month' ? '本月' : '本年'

  function changeHighlightMonth(year: number, month: number) {
    const weekKey = year === currentWeek.year && month === currentWeek.month ? currentWeek.key : collectionWeeksInMonth(year, month)[0]?.key ?? null
    setPeriod({ year, month, weekKey })
  }

  function openWeek(key: string) {
    setPeriod((current) => ({ ...current, weekKey: key }))
    setViewMode('week')
  }

  function openMonth(month: number) {
    changeHighlightMonth(period.year, month)
    setViewMode('month')
  }

  const grouped = useMemo(() => {
    const map = new Map<string, HighlightRow[]>()
    if (activeTab === 'frequency') return []
    for (const row of visibleRows) {
      const key = activeTab === 'url' ? row.page_url
        : activeTab === 'title' ? row.page_title.trim() || row.page_url
          : activeTab === 'period' && viewMode === 'month' ? highlightWeekKey(row.created_at)!
            : activeTab === 'period' && viewMode === 'year' ? highlightWeekKey(row.created_at)!.split('W')[0]
          : dayOf(row.created_at)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(row)
    }
    const groups = [...map.entries()]
    if (activeTab === 'period' && viewMode === 'month') groups.sort(([a], [b]) => parseCollectionWeekKey(a)!.index - parseCollectionWeekKey(b)!.index)
    if (activeTab === 'period' && viewMode === 'year') groups.sort(([a], [b]) => Number(b.split('M')[1]) - Number(a.split('M')[1]))
    return groups
  }, [visibleRows, activeTab, viewMode])

  const frequencies = useMemo(() => {
    const counts = new Map<string, { text: string; items: HighlightRow[] }>()
    for (const row of matchingRows) {
      const text = row.exact.trim()
      if (!text) continue
      const key = text.toLocaleLowerCase()
      const entry = counts.get(key)
      if (entry) entry.items.push(row)
      else counts.set(key, { text, items: [row] })
    }
    return [...counts.values()].sort((a, b) => b.items.length - a.items.length || a.text.localeCompare(b.text))
  }, [matchingRows])

  if (!supabaseReady) {
    return (
      <div className="p-10 text-center text-sm text-muted-foreground">
        未配置 Supabase（见 .env.example），无法展示插件同步的高亮数据。
      </div>
    )
  }
  if (!user) {
    return <div className="p-10 text-center text-sm text-muted-foreground">请先登录。</div>
  }
  if (loading) return <div className="p-10 text-center text-sm text-muted-foreground">加载中…</div>
  if (error) return <div className="p-10 text-center text-sm text-destructive">{error}</div>
  if (rows.length === 0) {
    return (
      <Card className="mx-4 mt-8 max-w-md sm:mx-auto sm:mt-16 items-center px-6 py-10 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-primary"><Highlighter className="size-6" /></span>
        <h2 className="text-xl font-semibold">你的收藏从这里开始</h2>
        <p className="text-base text-muted-foreground">先用 Words Highlight 插件在网页上划一些内容吧。</p>
      </Card>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[96rem] space-y-4 px-4 py-4 sm:px-6">
      <section aria-label="高亮浏览工具" className="rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-blue-50/70 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Highlighter className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold tracking-tight">我的高亮</h2>
              <p className="text-sm text-muted-foreground">按周、月、年回顾阅读中的词句与理解</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
              {query && <span role="status" className="text-xs text-muted-foreground">找到 {matchingRows.length} 条</span>}
              <Badge variant="secondary" className="rounded-full border border-primary/10 bg-accent px-3 py-1 text-primary">{rows.length} 条</Badge>
            </div>
          </div>
          <div className="relative w-full lg:w-80 xl:w-96">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input ref={searchInput} type="search" aria-label="搜索高亮" placeholder="搜索高亮的词语或短语" value={search} onChange={(event) => setSearch(event.target.value)} className="h-11 rounded-xl sm:h-10 border-blue-100 bg-white pl-10 pr-10 shadow-sm" />
            {search && <Button type="button" size="icon-sm" variant="ghost" aria-label="清空搜索" onClick={() => setSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="size-4" /></Button>}
          </div>
        </div>
        <div role="tablist" aria-label="高亮查看方式" className="mt-3 flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 sm:grid sm:grid-cols-5">
          {TABS.map(({ id, label }, index) => (
            <button
              key={id}
              id={`highlight-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              aria-controls="highlights-panel"
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              onKeyDown={(event) => {
                const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length
                  : event.key === 'ArrowLeft' ? (index - 1 + TABS.length) % TABS.length
                    : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1
                if (next < 0) return
                event.preventDefault()
                setActiveTab(TABS[next].id)
                document.getElementById(`highlight-tab-${TABS[next].id}`)?.focus()
              }}
              className={`min-h-11 shrink-0 rounded-lg px-3 py-2 whitespace-nowrap sm:min-h-9 text-center text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${activeTab === id ? 'bg-white text-primary shadow-sm ring-1 ring-primary/10' : 'text-muted-foreground hover:bg-white/70 hover:text-foreground'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      <div id="highlights-panel" role="tabpanel" aria-labelledby={`highlight-tab-${activeTab}`} className="space-y-6">
        {activeTab === 'period' && <>
          <HighlightPeriodNavigation viewMode={viewMode} year={period.year} month={period.month} selectedWeekKey={period.weekKey} currentWeek={currentWeek} counts={weekCounts} onChangeMonth={changeHighlightMonth} onSelectWeek={(weekKey) => setPeriod((current) => ({ ...current, weekKey }))} onSelectView={setViewMode} />
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/10 bg-gradient-to-r from-accent/70 via-card to-card px-5 py-5 sm:px-6">
            <div>
              <h3 className="text-lg font-semibold">{viewMode === 'week' ? selectedWeek?.key ?? '未知日期的高亮' : `${period.year} 年${viewMode === 'month' ? ` ${period.month} 月` : ''}`}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{viewMode === 'week' && selectedWeek ? `${formatCollectionWeekRange(selectedWeek)} · ` : ''}{visibleRows.length} 条{query ? '匹配高亮' : '高亮'}{viewMode === 'week' ? '' : viewMode === 'month' ? ' · 按周回顾' : ' · 按月回顾'}</p>
            </div>
            <span className="text-sm text-muted-foreground">按创建日期归档</span>
          </header>
        </>}
        {query && matchingRows.length === 0 ? (
          <Card className="items-center gap-2 px-5 py-12 text-center">
            <Search aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="font-medium">没有找到匹配的高亮</p>
            <p className="text-sm text-muted-foreground">试试其他词语，或清空搜索查看全部高亮。</p>
          </Card>
        ) : activeTab === 'period' && visibleRows.length === 0 ? (
          <Card className="items-center gap-2 px-5 py-12 text-center">
            <Highlighter aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="font-medium">{query ? `${periodName}没有匹配的高亮` : viewMode === 'week' && !period.weekKey ? '没有未知日期的高亮' : `${periodName}还没有高亮`}</p>
            <p className="text-sm text-muted-foreground">{query ? '切换周、月份或年份，查看其他匹配记录，或清空搜索。' : '切换周、月份或年份，回顾之前记录的词句与理解。'}</p>
          </Card>
        ) : activeTab === 'frequency' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/10 bg-gradient-to-r from-accent/70 via-card to-card px-5 py-5 sm:px-6">
              <div>
                <h3 className="text-lg font-semibold">高亮频次</h3>
                <p className="mt-1 text-sm text-muted-foreground">按完整选中文本统计，忽略首尾空格与大小写；点击条目查看笔记和上下文。</p>
              </div>
              <Badge variant="secondary">{frequencies.length} 条不同的高亮</Badge>
            </div>
            {frequencies.length === 0 ? (
              <Card className="items-center px-5 py-10 text-muted-foreground">暂无可统计的高亮文本。</Card>
            ) : (
              <ul className="space-y-3">
                {frequencies.map(({ text, items }, index) => {
                  const key = text.toLocaleLowerCase()
                  const expanded = expandedSelection === key
                  return (
                    <li key={key} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={expanded ? `frequency-details-${index}` : undefined}
                        onClick={() => setExpandedSelection(expanded ? null : key)}
                        className="flex w-full min-w-0 items-start gap-3 px-4 py-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:items-center sm:gap-5 sm:px-6 sm:py-5"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent font-semibold text-primary">{index + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-lg leading-7 font-semibold text-foreground [overflow-wrap:anywhere]">{text}</span>
                          <span className="mt-1 block text-sm text-muted-foreground">{items.length} 条记录 · {expanded ? '点击收起详情' : '点击查看笔记与上下文'}</span>
                        </span>
                        <Badge variant={items.length > 1 ? 'secondary' : 'outline'} className="mt-1 shrink-0 sm:mt-0">{items.length} 次</Badge>
                        <ChevronDown aria-hidden="true" className={`mt-1 size-5 shrink-0 text-muted-foreground transition-transform sm:mt-0 ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                      {expanded && (
                        <div id={`frequency-details-${index}`} className="space-y-3 border-t bg-secondary/30 px-4 py-4 sm:px-6 sm:py-5">
                          {items.map((item) => (
                            <div key={item.id} className="min-w-0 space-y-3 rounded-xl border border-border bg-card px-4 py-4 sm:px-5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="min-w-0 truncate font-medium text-foreground" title={item.page_title || item.page_url}>{item.page_title || item.page_url}</span>
                                {item.created_at && <time className="text-sm text-muted-foreground" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>}
                              </div>
                              <p className="break-words rounded-lg bg-accent/40 px-3 py-2 leading-relaxed whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
                                {item.prefix && <span className="text-muted-foreground">{item.prefix}</span>}
                                <mark style={getPluginHighlightStyle(item.color)} className="rounded px-0.5">{item.exact}</mark>
                                {item.suffix && <span className="text-muted-foreground">{item.suffix}</span>}
                              </p>
                              {item.note && <div className="border-l-2 border-primary/40 pl-3"><span className="font-semibold text-foreground">笔记：</span><MarkdownView compact>{item.note}</MarkdownView></div>}
                              {item.insight && <div className="border-l-2 border-amber-400 pl-3"><span className="font-semibold text-foreground">心得：</span><MarkdownView compact>{item.insight}</MarkdownView></div>}
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                                <a href={item.page_url} target="_blank" rel="noreferrer" aria-label={`来源：${item.page_title || item.page_url}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">打开原网页<ArrowUpRight className="size-4" /></a>
                                <div className="ml-auto flex items-center gap-1">
                                  <Button type="button" size="icon-sm" variant="ghost" disabled={saving} aria-label={'编辑高亮：' + item.exact} title="编辑高亮" className="text-muted-foreground hover:text-primary" onClick={() => openHighlightEditor(item)}><Pencil /></Button>
                                  <Button type="button" size="icon-sm" variant="ghost" disabled={deleting} aria-label={'删除高亮：' + item.exact} title="删除高亮" className="text-muted-foreground hover:text-destructive" onClick={() => { setHighlightToDelete(item); setDeleteError('') }}><Trash2 /></Button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        ) : grouped.map(([key, items]) => {
          const groupWeek = activeTab === 'period' && viewMode === 'month' ? parseCollectionWeekKey(key) : null
          const groupMonth = activeTab === 'period' && viewMode === 'year' ? Number(key.split('M')[1]) : null
          return <Card key={key} className="gap-0 overflow-hidden py-0">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-secondary/40 px-4 py-4 sm:gap-3 sm:px-5">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-lg font-semibold">
                  {activeTab === 'url' ? (
                    <a href={key} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-primary hover:underline">
                      <span className="truncate">{items[0].page_title || key}</span><ArrowUpRight className="size-4 shrink-0" />
                    </a>
                  ) : groupWeek ? `第 ${groupWeek.index} 周` : groupMonth ? `${period.year} 年 ${groupMonth} 月` : key}
                </h3>
                {activeTab === 'url' && <p className="truncate text-sm text-muted-foreground" title={key}>{key}</p>}
                {groupWeek && <p className="text-sm text-muted-foreground">{formatCollectionWeekRange(groupWeek)}</p>}
              </div>
              <Badge variant="outline">{items.length} 条</Badge>
              {groupWeek && <Button type="button" size="sm" variant="ghost" aria-label={`查看 ${groupWeek.key}`} onClick={() => openWeek(groupWeek.key)}>查看本周<ChevronRight /></Button>}
              {groupMonth && <Button type="button" size="sm" variant="ghost" aria-label={`查看 ${period.year} 年 ${groupMonth} 月`} onClick={() => openMonth(groupMonth)}>查看本月<ChevronRight /></Button>}
            </header>
            <ul className="divide-y">
              {items.map((item) => (
                <li key={item.id} className="min-w-0 space-y-3 px-4 py-4 sm:px-5 sm:py-5">
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <p className="min-w-0 flex-1 text-base leading-7 text-foreground [overflow-wrap:anywhere] sm:text-lg sm:leading-8">
                      <mark style={getPluginHighlightStyle(item.color)} className="rounded px-0.5">
                        {item.exact}
                      </mark>
                    </p>
                    <a href={item.page_url} target="_blank" rel="noreferrer" title={item.page_url} aria-label={`来源：${item.page_title || item.page_url}`} className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-1 self-start sm:min-h-0 text-sm text-primary hover:underline sm:ml-auto sm:max-w-[40%] sm:shrink-0">
                      <span className="truncate">{activeTab === 'url' ? '打开原网页' : activeTab === 'title' ? item.page_url : item.page_title || item.page_url}</span><ArrowUpRight className="size-4 shrink-0" />
                    </a>
                  </div>
                  {item.note && (
                    <div className="text-base leading-relaxed text-foreground">
                      <span className="font-medium">笔记：</span><MarkdownView compact>{item.note}</MarkdownView>
                    </div>
                  )}
                  {item.insight && (
                    <div className="text-base leading-relaxed text-foreground">
                      <span className="font-medium">心得：</span><MarkdownView compact>{item.insight}</MarkdownView>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{item.created_at ? new Date(item.created_at).toLocaleString() : ''}</span>
                    <div className="flex items-center gap-1">
                      <Button type="button" size="icon-sm" variant="ghost" disabled={saving} aria-label={'编辑高亮：' + item.exact} title="编辑高亮" className="text-muted-foreground hover:text-primary" onClick={() => openHighlightEditor(item)}><Pencil /></Button>
                      <Button type="button" size="icon-sm" variant="ghost" disabled={deleting} aria-label={'删除高亮：' + item.exact} title="删除高亮" className="text-muted-foreground hover:text-destructive" onClick={() => { setHighlightToDelete(item); setDeleteError('') }}><Trash2 /></Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        })}
      </div>
      <AlertDialog.Root open={highlightToDelete !== null} onOpenChange={(open) => { if (!open && !deleting) setHighlightToDelete(null) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
          <AlertDialog.Content
            className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 text-card-foreground shadow-lg"
            onEscapeKeyDown={(event) => { if (deleting) event.preventDefault() }}
            onCloseAutoFocus={(event) => { event.preventDefault(); searchInput.current?.focus() }}
          >
            <AlertDialog.Title className="text-lg font-semibold">删除这条高亮？</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">这条高亮及其笔记、心得将从高亮列表中移除，并同步到插件。</AlertDialog.Description>
            <p className="mt-3 max-h-32 overflow-y-auto rounded-md [overflow-wrap:anywhere] bg-muted px-3 py-2 text-sm">{highlightToDelete?.exact}</p>
            {deleteError && <p role="alert" className="mt-3 text-sm text-destructive">{deleteError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button type="button" variant="outline" size="sm" disabled={deleting}>取消</Button></AlertDialog.Cancel>
              <Button type="button" variant="destructive" size="sm" disabled={deleting} onClick={() => void removeHighlight()}>{deleting ? '正在删除…' : '确认删除'}</Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <Dialog.Root open={highlightToEdit !== null} onOpenChange={(open) => { if (!open && !saving) setHighlightToEdit(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
          <Dialog.Content
            className="fixed top-1/2 left-1/2 z-50 flex h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[120rem] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card p-5 text-card-foreground shadow-lg sm:p-8"
            onEscapeKeyDown={(event) => { if (saving) event.preventDefault() }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void saveHighlightEdit()
              }
            }}
            onCloseAutoFocus={(event) => { event.preventDefault(); searchInput.current?.focus() }}
          >
            <Dialog.Title className="text-2xl font-semibold">编辑高亮</Dialog.Title>
            <Dialog.Description className="mt-2 text-base text-muted-foreground">修改这条高亮的笔记、心得与颜色，保存后同步到插件。</Dialog.Description>
            <p className="mt-4 rounded-md bg-muted px-4 py-3 text-base leading-relaxed [overflow-wrap:anywhere]">
              <mark style={getPluginHighlightStyle(editColor)} className="rounded px-0.5">{highlightToEdit?.exact}</mark>
            </p>
            <fieldset className="mt-5" disabled={saving}>
              <legend className="text-base font-medium">高亮颜色</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {PLUGIN_HIGHLIGHT_COLOR_OPTIONS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={`高亮颜色：${label}`}
                    aria-pressed={editColor === id}
                    title={label}
                    onClick={() => setEditColor(id)}
                    style={getPluginHighlightStyle(id)}
                    className={`size-8 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${editColor === id ? 'border-foreground' : 'border-transparent'}`}
                  />
                ))}
              </div>
            </fieldset>
            <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4">
              <label className="flex min-h-0 flex-1 flex-col text-base font-medium">
                笔记
                <Textarea value={editNote} onChange={(event) => setEditNote(event.target.value)} rows={4} disabled={saving} placeholder="这段的翻译、词义、用法……" className="mt-1 min-h-24 flex-1 resize-none bg-white text-base leading-relaxed sm:text-lg" />
              </label>
              <label className="flex min-h-0 flex-1 flex-col text-base font-medium">
                心得
                <Textarea value={editInsight} onChange={(event) => setEditInsight(event.target.value)} rows={4} disabled={saving} placeholder="这个概念让你想到什么？你的理解、联想、疑问……" className="mt-1 min-h-24 flex-1 resize-none bg-white text-base leading-relaxed sm:text-lg" />
              </label>
            </div>
            {editError && <p role="alert" className="mt-3 shrink-0 text-sm text-destructive">{editError}</p>}
            <div className="mt-5 flex shrink-0 items-center justify-end gap-2">
              <span className="mr-auto text-xs text-muted-foreground">⌘/Ctrl + Enter 保存</span>
              <Dialog.Close asChild><Button type="button" variant="outline" disabled={saving}>取消</Button></Dialog.Close>
              <Button type="button" disabled={saving} onClick={() => void saveHighlightEdit()}>{saving ? '正在保存…' : '保存'}</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
