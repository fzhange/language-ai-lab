import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Check, Copy, LoaderCircle, Plus, RefreshCw, Sparkles, Square } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { askMentor, boundedHistory, messageText, type MentorMessage } from '../lib/mentor'
import { MarkdownView } from '../components/MarkdownView'
import { WelcomeCanvas } from '../components/WelcomeCanvas'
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

function MentorConversation() {
  const { user, accessToken } = useAuth()
  const [messages, setMessages] = useState<MentorMessage[]>([])
  const completed = useRef<MentorMessage[]>([])
  const request = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failedQuestion, setFailedQuestion] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const autoScroll = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)

  const cancelActive = useCallback(() => { generation.current++; request.current?.abort() }, [])
  useEffect(() => cancelActive, [cancelActive])

  useEffect(() => {
    if (autoScroll.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, busy, error])

  const send = useCallback((text: string): boolean => {
    const trimmed = text.trim()
    if (!trimmed || trimmed.length > 4000 || request.current) return false
    const controller = new AbortController()
    request.current = controller
    const version = ++generation.current
    const history = boundedHistory(completed.current)
    const next: MentorMessage[] = [...history, { id: crypto.randomUUID(), type: 'human', content: trimmed }]
    setMessages(next); setBusy(true); setError(null); setQuestion(''); setFailedQuestion('')
    autoScroll.current = true
    void askMentor({
      messages: next, userId: user?.id, accessToken, signal: controller.signal,
      onMessages: updated => { if (generation.current === version) setMessages(updated) },
    }).then(result => {
      if (generation.current === version) completed.current = boundedHistory(result)
    }).catch(reason => {
      if (generation.current !== version) return
      setFailedQuestion(trimmed)
      setError(controller.signal.aborted ? '已停止回答。你可以重新提问。' : reason instanceof Error ? reason.message : '暂时无法连接导师，请稍后重试。')
    }).finally(() => {
      if (generation.current === version) { request.current = null; setBusy(false); input.current?.focus() }
    })
    return true
  }, [user?.id, accessToken])

  function newConversation() {
    generation.current++
    request.current?.abort(); request.current = null
    completed.current = []
    setMessages([]); setQuestion(''); setError(null); setBusy(false); setFailedQuestion('')
    input.current?.focus()
  }
  function submit(event: FormEvent) { event.preventDefault(); send(question) }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card/50 px-4 py-3 sm:px-6">
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><span className="flex size-6 items-center justify-center rounded-full bg-accent text-primary"><Sparkles className="size-3.5" /></span>从一个困惑开始，理解它背后的逻辑。</p>
        <div className="flex items-center gap-1">
          {messages.length > 0 && <CopyButton text={conversationText(messages)} label="复制全部对话" withText />}
          <Button variant="ghost" size="sm" onClick={newConversation} aria-label="开始新的导师对话"><Plus className="size-4" /><span className="hidden sm:inline">新对话</span></Button>
        </div>
      </div>

      <div ref={scroll} onScroll={() => { const element = scroll.current; if (element) autoScroll.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100 }} className="min-h-0 flex-1 overflow-y-auto" role="region" aria-label="意境对话">
        {messages.length === 0 ? (
          <div className="relative min-h-full">
            <WelcomeCanvas className="pointer-events-none absolute inset-0 h-full w-full" />
            <div className="relative mx-auto flex min-h-full max-w-4xl flex-col justify-center px-5 py-10 sm:px-10 sm:py-14">
              <div className="flex items-start gap-6">
                <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-primary/15 bg-accent text-primary"><Sparkles className="size-7" /></div>
                <div>
                  <h2 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">让语言，看得见。</h2>
                  <p className="mt-4 max-w-xl text-base leading-8 text-muted-foreground">一个词的含义，藏在它的来处与场景里。<br className="hidden sm:block" />把你的问题带来，我们一起把它还原成具体、鲜活的画面。</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-6xl space-y-7 px-4 py-7 sm:px-8">
            {messages.map((message, index) => {
              const text = messageText(message)
              const key = message.id ?? `${message.type}-${index}`
              if (message.type === 'human') return <div key={key} className="flex items-center justify-end gap-2"><CopyButton text={text} label="复制这条提问" /><div className="max-w-[90%] rounded-2xl rounded-tr-sm bg-accent px-5 py-3 text-lg leading-8 whitespace-pre-wrap">{text}</div></div>
              if (message.type === 'ai' && text) return <article key={key} aria-label="导师回答" className="flex min-w-0 gap-3"><span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-primary"><Sparkles className="size-4" /></span><div className="min-w-0 flex-1 pt-1"><MarkdownView large>{text}</MarkdownView><div className="mt-1"><CopyButton text={text} label="复制这条回答" /></div></div></article>
              return null
            })}
            {busy && <p role="status" className="flex items-center gap-2 pl-11 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />导师正在思考…</p>}
            {error && <div role="alert" className="rounded-xl border border-destructive/15 bg-card p-4"><p className="text-sm text-destructive">{error}</p>{failedQuestion && <Button variant="ghost" size="sm" className="mt-2" onClick={() => send(failedQuestion)}><RefreshCw className="size-3.5" />重新回答</Button>}</div>}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t bg-card px-4 pt-4 pb-3 sm:px-8">
        <form onSubmit={submit} className="mx-auto max-w-4xl">
          <div className="flex items-end gap-3 rounded-2xl border bg-background px-4 py-3 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
            <Textarea ref={input} value={question} maxLength={4000} onChange={event => setQuestion(event.target.value)} aria-label="向意境提问" placeholder="写下你的英语问题，或贴上一句想理解的英文…" rows={2} className="min-h-12 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(question) } }} />
            {busy ? <Button type="button" size="icon" variant="outline" aria-label="停止回答" onClick={() => request.current?.abort()}><Square className="size-4" /></Button> : <Button type="submit" size="icon" disabled={!question.trim()} aria-label="发送问题" className="shrink-0 rounded-xl"><ArrowUp className="size-5" /></Button>}
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">Enter 发送 · Shift + Enter 换行 · 在例句与语境中理解英语</p>
        </form>
      </div>
    </div>
  )
}
