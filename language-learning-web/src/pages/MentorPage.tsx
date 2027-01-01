import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Check, Copy, History, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Square, Trash2, X } from 'lucide-react'
import { Bot } from 'botkin'
import { AlertDialog, Dialog } from 'radix-ui'
import { useAuth } from '../lib/auth'
import { askMentor, boundedHistory, createMentorThread, deleteMentorTurn, listMentorThreads, messageText, readMentorThread, withoutMentorTurn, type MentorMessage, type MentorQuestion, type MentorThread } from '../lib/mentor'
import { useSidebarCollapse } from '../lib/use-sidebar-collapse'
import { useSidebarResize } from '../lib/use-sidebar-resize'
import { MarkdownView } from '../components/MarkdownView'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'

export function MentorPage() {
  const { user } = useAuth()
  return <MentorConversation key={user?.id ?? 'anonymous'} />
}

function conversationText(messages: MentorMessage[]): string {
  return messages
    .filter(message => message.type === 'human' || (message.type === 'ai' && messageText(message).trim()))
    .map(message => `${message.type === 'human' ? '我' : '意境'}：\n${messageText(message).trim()}`)
    .join('\n\n')
}

function CopyButton({ text, label, withText = false }: { text: string; label: string; withText?: boolean }) {
  const [copied, setCopied] = useState(false)
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch { /* 剪贴板不可用时静默失败 */ }
  }, [text])
  return (
    <Button type="button" variant="ghost" size="xs" onClick={copy} aria-label={label} title={label} className="text-muted-foreground hover:text-primary">
      {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
      {withText && <span className="hidden sm:inline">{copied ? '已复制' : label}</span>}
    </Button>
  )
}

function MentorHistory({ accessToken, activeId, revision, collapsed, width, onOpen, onNew }: {
  accessToken: string
  activeId?: string
  revision: number
  collapsed: boolean
  width: number
  onOpen: (threadId: string) => void
  onNew: () => void
}) {
  const [threads, setThreads] = useState<MentorThread[]>([])
  const [nextOffset, setNextOffset] = useState(0)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ message: string; offset: number } | null>(null)
  const request = useRef<AbortController | null>(null)

  const load = useCallback(async (offset: number) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const result = await listMentorThreads(accessToken, offset, controller.signal)
      if (controller.signal.aborted) return
      setThreads(previous => offset ? [...previous, ...result.threads.filter(thread => !previous.some(item => item.thread_id === thread.thread_id))] : result.threads)
      setNextOffset(offset + result.threads.length)
      setMore(result.more)
      setError(null)
    } catch (reason) {
      if (!controller.signal.aborted) setError({ message: reason instanceof Error ? reason.message : '暂时无法加载历史对话。', offset })
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [accessToken])

  useEffect(() => {
    // Refresh the visible list after a saved turn changes on the server.
    // oxlint-disable-next-line react/set-state-in-effect
    void load(0)
    return () => request.current?.abort()
  }, [load, revision])

  function loadNextPage() {
    setLoading(true)
    setError(null)
    void load(error?.offset ?? nextOffset)
  }

  const history = (
    <>
      <div className="border-b px-3 py-2">
        <Button variant="ghost" size="sm" className="w-full justify-start gap-2 rounded-md text-sm" onClick={onNew} aria-label="开始新的导师对话">
          <Plus className="size-4" />新对话
        </Button>
      </div>
      <nav aria-label="历史对话" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3">
        <ul className="space-y-0.5">
          {threads.map(thread => {
            const selected = activeId === thread.thread_id
            const title = thread.extracted?.first_question?.slice(0, 120) || '空对话'
            return <li key={thread.thread_id}>
              <Button variant="ghost" size="sm" aria-current={selected || undefined} onClick={() => onOpen(thread.thread_id)}
                className={`w-full justify-start rounded-md px-2.5 text-sm ${selected ? 'bg-accent font-semibold text-primary hover:bg-accent hover:text-primary' : 'text-muted-foreground'}`}>
                <span className="truncate" title={title}>{title}</span>
              </Button>
            </li>
          })}
        </ul>
        {loading && <p role="status" className="px-2.5 py-2 text-sm text-muted-foreground">正在加载历史对话…</p>}
        {error && <p role="alert" className="px-2.5 py-2 text-sm text-destructive">{error.message}</p>}
        {!loading && !error && threads.length === 0 && <p className="px-2.5 py-2 text-sm text-muted-foreground">还没有历史对话。</p>}
        {!loading && (more || error) && <Button variant="ghost" size="sm" className="mt-1 text-sm" onClick={loadNextPage}>{error ? '重试' : '加载更多'}</Button>}
      </nav>
    </>
  )

  return (
    <>
      <aside id="mentor-history-panel" aria-label="Mentor 对话" style={{ width }} className={collapsed ? 'hidden' : 'hidden min-h-0 shrink-0 flex-col bg-muted/35 lg:flex'}>
        <h2 className="flex h-12 shrink-0 items-center border-b px-5 text-sm font-semibold">历史对话</h2>
        {history}
      </aside>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 lg:hidden" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-72 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] max-w-[calc(100vw-3rem)] flex-col border-r bg-card shadow-xl outline-none lg:hidden">
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
            <Dialog.Title className="text-sm font-semibold">历史对话</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="icon-sm" aria-label="关闭历史对话"><X /></Button></Dialog.Close>
          </div>
          {history}
        </Dialog.Content>
      </Dialog.Portal>
    </>
  )
}

function MentorConversation() {
  const { accessToken } = useAuth()
  const [messages, setMessages] = useState<MentorMessage[]>([])
  const completed = useRef<MentorMessage[]>([])
  const thread = useRef<{ id: string; created: boolean } | null>(null)
  const [activeId, setActiveId] = useState<string>()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [historyCollapsed, setHistoryCollapsed] = useSidebarCollapse('mentor-sidebar-collapsed')
  const { layoutRef, sidebarWidth, separatorProps } = useSidebarResize('mentor-sidebar-width', 488)
  const request = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failedQuestion, setFailedQuestion] = useState<MentorQuestion | null>(null)
  const [turnToDelete, setTurnToDelete] = useState<MentorQuestion | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const autoScroll = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)

  const cancelActive = useCallback(() => {
    generation.current++
    request.current?.abort()
    request.current = null
  }, [])
  useEffect(() => cancelActive, [cancelActive])

  useEffect(() => {
    if (!historyOpen || !window.matchMedia) return
    const desktop = window.matchMedia('(min-width: 64rem)')
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setHistoryOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [historyOpen])

  useEffect(() => {
    if (autoScroll.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, busy, error])

  const send = useCallback((text: string, retry?: MentorQuestion) => {
    const trimmed = text.trim()
    if (!trimmed || trimmed.length > 4000 || request.current) return false
    const controller = new AbortController()
    request.current = controller
    const version = ++generation.current
    const turn = retry ?? { id: crypto.randomUUID(), type: 'human', content: trimmed }
    const history = accessToken ? completed.current : boundedHistory(completed.current)
    const existing = history.findIndex(message => message.id === turn.id)
    const next = [...(existing < 0 ? history : history.slice(0, existing)), turn]
    setMessages(next); setBusy(true); setError(null); setQuestion(''); setFailedQuestion(null)
    autoScroll.current = true

    async function run() {
      let saved: { threadId: string; accessToken: string } | undefined
      if (accessToken) {
        const active = thread.current ?? { id: crypto.randomUUID(), created: false }
        thread.current = active
        if (!active.created) {
          await createMentorThread(active.id, accessToken, controller.signal)
          active.created = true
        }
        controller.signal.throwIfAborted()
        setActiveId(active.id)
        saved = { threadId: active.id, accessToken }
      }
      return askMentor({
        messages: next, question: turn, saved, signal: controller.signal,
        onMessages: updated => { if (generation.current === version) setMessages(updated) },
      })
    }

    void run().then(result => {
      if (generation.current === version) completed.current = result
    }).catch(reason => {
      if (generation.current !== version) return
      setFailedQuestion(turn)
      setError(controller.signal.aborted ? '已停止回答。你可以重新提问。' : reason instanceof Error ? reason.message : '暂时无法连接导师，请稍后重试。')
    }).finally(() => {
      if (generation.current === version) {
        request.current = null
        setBusy(false)
        if (accessToken && thread.current?.created) setHistoryRevision(current => current + 1)
        input.current?.focus()
      }
    })
    return true
  }, [accessToken])

  async function openConversation(threadId: string) {
    setHistoryOpen(false)
    if (!accessToken || threadId === thread.current?.id) return
    if (busy && thread.current?.created) setHistoryRevision(current => current + 1)
    cancelActive()
    const controller = new AbortController()
    request.current = controller
    const version = generation.current
    setOpening(true); setBusy(false); setError(null)
    try {
      const transcript = await readMentorThread(threadId, accessToken, controller.signal)
      if (generation.current !== version) return
      thread.current = { id: threadId, created: true }
      setActiveId(threadId)
      completed.current = transcript
      autoScroll.current = true
      setMessages(transcript); setQuestion('')
      const lastQuestion = transcript.findLastIndex(message => message.type === 'human')
      const lastMessage = transcript.at(-1)
      const unfinished = lastQuestion >= 0 && (lastMessage?.type !== 'ai' || lastMessage.tool_calls?.length || !messageText(lastMessage).trim())
      const pending = unfinished ? transcript[lastQuestion] : null
      setFailedQuestion(pending?.id ? { id: pending.id, type: 'human', content: messageText(pending) } : null)
    } catch (reason) {
      if (generation.current === version) setError(reason instanceof Error ? reason.message : '暂时无法打开对话。')
    } finally {
      if (generation.current === version) { request.current = null; setOpening(false); input.current?.focus() }
    }
  }

  async function removeTurn() {
    if (!turnToDelete || request.current) return
    const controller = new AbortController()
    request.current = controller
    const version = generation.current
    const active = thread.current
    setDeleting(true)
    setDeleteError('')
    try {
      if (active?.created && !accessToken) throw new Error('请重新登录后删除这一轮。')
      if (active?.created && accessToken) {
        const transcript = await deleteMentorTurn(active.id, turnToDelete.id, accessToken, controller.signal)
        if (generation.current !== version) return
        completed.current = transcript
        setMessages(transcript)
        setHistoryRevision(current => current + 1)
      } else {
        completed.current = withoutMentorTurn(completed.current, turnToDelete.id)
        setMessages(current => withoutMentorTurn(current, turnToDelete.id))
      }
      if (failedQuestion?.id === turnToDelete.id) {
        setFailedQuestion(null)
        setError(null)
      }
      setTurnToDelete(null)
    } catch (reason) {
      if (generation.current === version) setDeleteError(reason instanceof Error ? reason.message : '暂时无法删除这一轮。')
    } finally {
      if (generation.current === version) {
        request.current = null
        setDeleting(false)
      }
    }
  }

  function newConversation() {
    setHistoryOpen(false)
    if (busy && thread.current?.created) setHistoryRevision(current => current + 1)
    cancelActive()
    thread.current = null
    setActiveId(undefined)
    completed.current = []
    setMessages([]); setQuestion(''); setError(null); setBusy(false); setOpening(false); setFailedQuestion(null)
    input.current?.focus()
  }
  function submit(event: FormEvent) { event.preventDefault(); send(question) }

  const firstQuestion = messages.find(message => message.type === 'human')
  const title = firstQuestion ? messageText(firstQuestion) : activeId ? '空对话' : '新对话'

  return (
    <Dialog.Root open={Boolean(accessToken && historyOpen)} onOpenChange={setHistoryOpen}>
      <div ref={layoutRef} className="flex h-full min-h-0 min-w-0 overflow-hidden">
        {accessToken && <MentorHistory accessToken={accessToken} activeId={activeId} revision={historyRevision} collapsed={historyCollapsed} width={sidebarWidth} onOpen={threadId => void openConversation(threadId)} onNew={newConversation} />}
        {accessToken && !historyCollapsed && <div
          {...separatorProps}
          aria-label="调整历史对话宽度"
          aria-controls="mentor-history-panel"
          className="group relative hidden w-2 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-muted/35 outline-none hover:bg-accent focus-visible:bg-accent lg:flex"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-px bg-border group-hover:bg-primary/50 group-focus-visible:bg-primary" />
          <span aria-hidden="true" className="pointer-events-none z-10 h-9 w-0.5 rounded-full bg-muted-foreground/45 group-hover:bg-primary group-focus-visible:bg-primary" />
        </div>}
        <section aria-label="当前对话" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card/50 px-3 sm:px-5">
            {accessToken && <Dialog.Trigger asChild>
              <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="打开历史对话" title="打开历史对话"><History /></Button>
            </Dialog.Trigger>}
            {accessToken && <Button variant="ghost" size="icon-sm" className="hidden lg:inline-flex"
              aria-label={historyCollapsed ? '展开历史对话' : '收起历史对话'} title={historyCollapsed ? '展开历史对话' : '收起历史对话'}
              aria-expanded={!historyCollapsed} aria-controls="mentor-history-panel" onClick={() => setHistoryCollapsed(current => !current)}>
              {historyCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>}
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={title}>{title}</h2>
            {messages.length > 0 && <CopyButton text={conversationText(messages)} label="复制全部对话" withText />}
            <Button variant="ghost" size="icon-sm" className={accessToken && !historyCollapsed ? 'lg:hidden' : undefined} onClick={newConversation} aria-label={accessToken ? '新对话' : '开始新的导师对话'} title="新对话"><Plus /></Button>
          </header>

          {opening && <p role="status" className="shrink-0 px-5 py-2 text-sm text-muted-foreground">正在打开对话…</p>}
          {error && messages.length === 0 && <p role="alert" className="shrink-0 px-5 py-2 text-sm text-destructive">{error}</p>}
          <div ref={scroll} onScroll={() => { const element = scroll.current; if (element) autoScroll.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100 }} className="min-h-0 flex-1 overflow-y-auto" role="region" aria-label="意境对话">
            {messages.length === 0 ? (
              <div className="min-h-full">
                <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="mb-6"><Bot name="Pip" size={176} className="pip-bot" label="" /></div>
                  <h2 className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">让语言，看得见。</h2>
                  <p className="mt-4 max-w-xl text-base leading-8 text-muted-foreground">一个词的含义，藏在它的来处与场景里。<br className="hidden sm:block" />把你的问题带来，我们一起把它还原成具体、鲜活的画面。</p>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-6xl space-y-7 px-4 py-7 sm:px-8">
                {messages.map((message, index) => {
                  const text = messageText(message)
                  const { id } = message
                  const key = id ?? `${message.type}-${index}`
                  if (message.type === 'human') return <div key={key} className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:justify-end sm:gap-2">
                    <div className="order-last flex shrink-0 items-center sm:order-first">
                      <CopyButton text={text} label="复制这条提问" />
                      {id && <Button type="button" variant="ghost" size="icon-xs" disabled={busy || opening || deleting}
                        aria-label="删除这一轮" title="删除这一轮" className="text-muted-foreground hover:text-destructive"
                        onClick={() => { setDeleteError(''); setTurnToDelete({ id, type: 'human', content: text }) }}>
                        <Trash2 className="size-3.5" />
                      </Button>}
                    </div>
                    <div className="min-w-0 max-w-full rounded-2xl rounded-tr-sm bg-accent px-4 py-3 text-base leading-7 whitespace-pre-wrap [overflow-wrap:anywhere] sm:max-w-[90%] sm:px-5 sm:text-lg sm:leading-8">{text}</div>
                  </div>
                  if (message.type === 'ai' && text) return <article key={key} aria-label="导师回答" className="flex min-w-0 gap-2 sm:gap-3"><Bot name="Pip" size={48} state={busy && message === messages.at(-1) ? 'speaking' : 'idle'} follow={false} className="pip-bot shrink-0" label="" /><div className="min-w-0 flex-1 pt-1"><MarkdownView large>{text}</MarkdownView><div className="mt-1"><CopyButton text={text} label="复制这条回答" /></div></div></article>
                  return null
                })}
                {busy && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Bot name="Pip" size={44} state="thinking" follow={false} className="pip-bot shrink-0" label="" />导师正在思考…</div>}
                {(error || failedQuestion) && <div className="rounded-xl border border-destructive/15 bg-card p-4">
                  <p role={error ? 'alert' : undefined} className="text-sm text-muted-foreground">{error ?? '上一条提问尚未完成。'}</p>
                  {failedQuestion && <Button variant="ghost" size="sm" className="mt-2" disabled={opening} onClick={() => send(failedQuestion.content, failedQuestion)}><RefreshCw className="size-3.5" />重新回答</Button>}
                </div>}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t bg-card px-3 pt-3 pb-2 sm:px-8 sm:pt-4 sm:pb-3">
            <form onSubmit={submit} className="mx-auto max-w-4xl">
              <div className="flex items-end gap-2 rounded-2xl border bg-background px-3 py-2 sm:gap-3 sm:px-4 sm:py-3 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
                <Textarea ref={input} value={question} maxLength={4000} onChange={event => setQuestion(event.target.value)} aria-label="向意境提问" enterKeyHint="enter" placeholder="写下你的英语问题，或贴上一句想理解的英文…" rows={2} className="min-h-12 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !window.matchMedia?.('(pointer: coarse)').matches) { event.preventDefault(); send(question) } }} />
                {busy ? <Button type="button" size="icon" variant="outline" aria-label="停止回答" onClick={() => request.current?.abort()}><Square className="size-4" /></Button> : <Button type="submit" size="icon" disabled={opening || !question.trim()} aria-label="发送问题" className="shrink-0 rounded-xl"><ArrowUp className="size-5" /></Button>}
              </div>
              <p className="mt-2 text-center text-[11px] text-muted-foreground"><span className="hidden sm:inline">Enter 发送 · Shift + Enter 换行 · </span><span className="sm:hidden">点按箭头发送 · </span>在例句与语境中理解英语</p>
            </form>
          </div>

        </section>
      </div>

      <AlertDialog.Root open={turnToDelete !== null} onOpenChange={open => { if (!open && !deleting) setTurnToDelete(null) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
          <AlertDialog.Content
            className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 text-card-foreground shadow-lg"
            onEscapeKeyDown={event => { if (deleting) event.preventDefault() }}
            onCloseAutoFocus={event => { event.preventDefault(); input.current?.focus() }}
          >
            <AlertDialog.Title className="text-lg font-semibold">删除这一轮？</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">这条提问和对应的回答将从对话中删除。</AlertDialog.Description>
            <p className="mt-3 truncate rounded-md bg-muted px-3 py-2 text-sm" title={turnToDelete?.content}>{turnToDelete?.content}</p>
            {deleteError && <p role="alert" className="mt-3 text-sm text-destructive">{deleteError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button variant="outline" size="sm" disabled={deleting}>取消</Button></AlertDialog.Cancel>
              <Button variant="destructive" size="sm" disabled={deleting} onClick={() => void removeTurn()}>{deleting ? '正在删除…' : '删除这一轮'}</Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Dialog.Root>
  )
}
