/** 知识库笔记页：从 generic-agent-service 的 /notes 接口拉取 nature-of-language MD 笔记并渲染。 */

import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Bot } from 'botkin'

import { MarkdownView } from '../components/MarkdownView'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { LANGGRAPH_URL } from '../lib/config'
import { useSidebarCollapse } from '../lib/use-sidebar-collapse'
import { useSidebarResize } from '../lib/use-sidebar-resize'

interface NoteMeta {
  path: string
  title: string
}

export function NotesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [notes, setNotes] = useState<NoteMeta[]>([])
  const [content, setContent] = useState('')
  const [loadedPath, setLoadedPath] = useState('')
  const [listError, setListError] = useState('')
  const [contentError, setContentError] = useState('')
  const [loadingList, setLoadingList] = useState(true)
  const [directoryCollapsed, setDirectoryCollapsed] = useSidebarCollapse('notes-sidebar-collapsed')
  const { layoutRef, sidebarWidth, separatorProps } = useSidebarResize('notes-sidebar-width', 328, !loadingList)

  const requestedNote = searchParams.get('note')
  const selected = notes.find((note) => note.path === requestedNote)?.path ?? notes[0]?.path ?? ''
  const loadingContent = Boolean(selected) && loadedPath !== selected

  function selectNote(path: string) {
    setSearchParams((params) => {
      const next = new URLSearchParams(params)
      next.set('note', path)
      return next
    })
  }

  useEffect(() => {
    fetch(`${LANGGRAPH_URL}/notes`)
      .then((res) => {
        if (!res.ok) throw new Error(`加载笔记清单失败（HTTP ${res.status}）`)
        return res.json() as Promise<NoteMeta[]>
      })
      .then((data) => setNotes(data))
      .catch((err: Error) => setListError(err.message))
      .finally(() => setLoadingList(false))
  }, [])

  useEffect(() => {
    if (!selected || requestedNote === selected) return
    setSearchParams((params) => {
      const next = new URLSearchParams(params)
      next.set('note', selected)
      return next
    }, { replace: true })
  }, [selected, requestedNote, setSearchParams])

  useEffect(() => {
    if (!selected) return
    fetch(`${LANGGRAPH_URL}/notes/${encodeURIComponent(selected)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`加载笔记失败（HTTP ${res.status}）`)
        return res.text()
      })
      .then((text) => {
        setContent(text)
        setContentError('')
      })
      .catch((err: Error) => setContentError(err.message))
      .finally(() => setLoadedPath(selected))
  }, [selected])

  const grouped = useMemo(() => {
    const map = new Map<string, NoteMeta[]>()
    for (const note of notes) {
      const dir = note.path.includes('/') ? note.path.split('/')[0] : '根目录'
      if (!map.has(dir)) map.set(dir, [])
      map.get(dir)!.push(note)
    }
    return [...map.entries()]
  }, [notes])

  if (loadingList) return <div className="p-10 text-center text-sm text-muted-foreground">加载中…</div>
  if (listError) {
    return (
      <div className="p-10 text-center text-sm text-destructive">
        {listError}。请确认 generic-agent-service 已启动（uv run langgraph dev）。
      </div>
    )
  }

  return (
    <div ref={layoutRef} className="flex h-full min-h-0 min-w-0 flex-col md:flex-row">
      <label className="flex shrink-0 items-center gap-3 border-b bg-card px-4 py-2 md:hidden">
        <span className="shrink-0 text-sm font-medium">知识目录</span>
        <select aria-label="选择知识笔记" value={selected} onChange={(event) => selectNote(event.target.value)} className="h-11 min-w-0 flex-1 rounded-lg border bg-background px-3 text-base">
          {grouped.map(([dir, items]) => <optgroup key={dir} label={dir}>
            {items.map((note) => <option key={note.path} value={note.path}>{note.title || note.path.split('/').pop()}</option>)}
          </optgroup>)}
        </select>
      </label>
      <aside
        aria-label="知识目录"
        style={{ '--notes-sidebar-width': `${directoryCollapsed ? 48 : sidebarWidth}px` } as CSSProperties}
        className={`hidden shrink-0 overflow-y-auto border-r bg-card md:block md:w-[var(--notes-sidebar-width)] ${directoryCollapsed ? 'p-2' : 'p-5'}`}
      >
        <div className={`flex items-center justify-between gap-2 ${directoryCollapsed ? 'md:justify-center' : 'mb-5'}`}>
          <h2 className={`flex min-w-0 items-center gap-2 text-lg font-semibold ${directoryCollapsed ? 'md:sr-only' : ''}`}><Bot name="Professor" size={38} follow={false} className="pip-bot shrink-0" label="" /><span className="truncate">知识目录</span></h2>
          {!directoryCollapsed && <Badge variant="secondary" className="ml-auto shrink-0">{notes.length} 篇</Badge>}
          <Button variant="ghost" size="icon-sm" aria-label={directoryCollapsed ? '展开知识目录' : '收起知识目录'} title={directoryCollapsed ? '展开知识目录' : '收起知识目录'} aria-expanded={!directoryCollapsed} aria-controls="notes-directory-content" onClick={() => setDirectoryCollapsed((current) => !current)}>
            {directoryCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        </div>
        <div id="notes-directory-content" hidden={directoryCollapsed}>
        {grouped.map(([dir, items]) => (
          <section key={dir} className="mb-5">
            <h3 className="mb-2 px-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{dir}</h3>
            {items.map((note) => (
              <button
                key={note.path}
                onClick={() => selectNote(note.path)}
                className={`mb-0.5 block w-full truncate rounded-md px-3 py-2 text-left text-base transition-colors ${
                  selected === note.path
                    ? 'bg-accent font-medium text-primary'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
                title={note.title}
              >
                {note.path.split('/').pop()}
              </button>
            ))}
          </section>
        ))}
        </div>
      </aside>
      {!directoryCollapsed && <div
        {...separatorProps}
        aria-label="调整知识目录宽度"
        className="group hidden w-2 shrink-0 cursor-col-resize touch-none items-center justify-center bg-border/40 transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-2 focus-visible:outline-primary md:flex"
      >
        <span className="h-10 w-0.5 rounded-full bg-muted-foreground/50 group-hover:bg-primary group-focus-visible:bg-primary" />
      </div>}
      <article className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-[96rem] rounded-xl border bg-card px-4 py-5 shadow-sm sm:px-6 sm:py-10">
          {loadingContent && <p className="text-base text-muted-foreground">加载中…</p>}
          {contentError && <p className="text-base text-destructive">{contentError}</p>}
          {!loadingContent && !contentError && (
            <div className="mx-auto max-w-6xl">
              <MarkdownView large>{content}</MarkdownView>
            </div>
          )}
        </div>
      </article>
    </div>
  )
}
