import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, BookOpenText, Check, ChevronRight, Lightbulb, LoaderCircle, MessageCircle, Plus, RefreshCw, Sparkles, Square } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { askMentor, boundedHistory, messageText, type MentorMessage } from '../lib/mentor'
import { MentorAppView } from '../components/MentorAppView'
import { MarkdownView } from '../components/MarkdownView'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'

const STARTERS = [
  { icon: Lightbulb, label: '理解表达的差别', example: '“I have lived here” 和 “I lived here” 有什么区别？', question: '“I have lived here” 和 “I lived here” 有什么区别？请用真实语境和互动例句帮我理解。' },
  { icon: BookOpenText, label: '建立词语的直觉', example: 'say、tell 和 speak，分别强调什么？', question: 'say、tell 和 speak 分别强调什么？请比较真实例句，让我试着判断它们的用法。' },
  { icon: MessageCircle, label: '说得更自然', example: '怎么礼貌地表达「我想再考虑一下」？', question: '怎么用英语礼貌地表达「我想再考虑一下」？请比较不同场合的说法。' },
]

export function MentorPage() {
  const { user } = useAuth()
  return <MentorConversation key={user?.id ?? 'anonymous'} />
}

function MentorConversation() {
  const { user, accessToken } = useAuth()
  const [messages, setMessages] = useState<MentorMessage[]>([])
  const completed = useRef<MentorMessage[]>([])
  const contexts = useRef(new Map<string, Record<string, unknown>>())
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
    const retainedIds = new Set(history.filter(message => message.type === 'tool').map(message => message.tool_call_id))
    const context = [...contexts.current].filter(([id]) => retainedIds.has(id)).slice(-6).map(([id, value]) => ({ tool_call_id: id, ...value }))
    void askMentor({ messages: next, context, userId: user?.id, accessToken, signal: controller.signal,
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

  const updateContext = useCallback((id: string, context: Record<string, unknown>) => {
    contexts.current.set(id, context)
    if (contexts.current.size > 6) contexts.current.delete(contexts.current.keys().next().value!)
  }, [])

  function newConversation() {
    generation.current++
    request.current?.abort(); request.current = null
    completed.current = []; contexts.current.clear()
    setMessages([]); setQuestion(''); setError(null); setBusy(false); setFailedQuestion('')
    input.current?.focus()
  }
  function submit(event: FormEvent) { event.preventDefault(); send(question) }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card/50 px-4 py-3 sm:px-6">
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><span className="flex size-6 items-center justify-center rounded-full bg-accent text-primary"><Sparkles className="size-3.5" /></span>从一个困惑开始，理解它背后的逻辑。</p>
        <Button variant="ghost" size="sm" onClick={newConversation} aria-label="开始新的导师对话"><Plus className="size-4" /><span className="hidden sm:inline">新对话</span></Button>
      </div>

      <div ref={scroll} onScroll={() => { const element = scroll.current; if (element) autoScroll.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100 }} className="min-h-0 flex-1 overflow-y-auto" role="region" aria-label="英语导师对话">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-center px-5 py-10 sm:px-10 sm:py-14">
            <div className="mb-6 flex size-14 items-center justify-center rounded-2xl border border-primary/15 bg-accent text-primary"><Sparkles className="size-7" /></div>
            <p className="mb-3 text-xs font-semibold tracking-[0.18em] text-primary uppercase">Your English mentor</p>
            <h2 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">让英语，变得有道理。</h2>
            <p className="mt-4 max-w-xl text-base leading-8 text-muted-foreground">语法为什么这样用？两个词有什么微妙的差别？<br className="hidden sm:block" />把你的问题带来，我们一起从语境、例句和练习中找答案。</p>
            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {STARTERS.map(starter => {
                const Icon = starter.icon
                return <button key={starter.label} type="button" onClick={() => send(starter.question)} className="group flex flex-col items-start rounded-xl border bg-card p-5 text-left transition-colors hover:border-primary/35 hover:bg-accent/30 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
                  <Icon className="mb-4 size-5 text-primary" />
                  <span className="mb-2 text-sm font-semibold">{starter.label}</span>
                  <span className="text-sm leading-6 text-muted-foreground">{starter.example}</span>
                  <ChevronRight className="mt-4 size-4 self-end text-muted-foreground transition-transform group-hover:translate-x-1" />
                </button>
              })}
            </div>
            <p className="mt-7 flex items-center gap-2 text-xs text-muted-foreground"><Check className="size-3.5 text-primary" />理解含义 · 对比例句 · 试着运用</p>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-7 px-4 py-7 sm:px-8">
            {messages.map((message, index) => {
              const text = messageText(message)
              const key = message.id ?? `${message.type}-${index}`
              if (message.type === 'human') return <div key={key} className="flex justify-end"><div className="max-w-[90%] rounded-2xl rounded-tr-sm bg-accent px-5 py-3 text-base leading-7 whitespace-pre-wrap">{text}</div></div>
              if (message.type === 'ai' && text) return <article key={key} aria-label="导师回答" className="flex min-w-0 gap-3"><span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-primary"><Sparkles className="size-4" /></span><div className="min-w-0 flex-1 pt-1"><MarkdownView>{text}</MarkdownView></div></article>
              if (message.type === 'tool' && message.name === 'show_comparison') {
                if (message.status === 'error' || !message.artifact?.structured_content) {
                  const turnEnd = messages.findIndex((item, offset) => offset > index && item.type === 'human')
                  const corrected = messages.slice(index + 1, turnEnd < 0 ? undefined : turnEnd).some(item => item.type === 'tool' && item.name === 'show_comparison' && item.status !== 'error' && item.artifact?.structured_content)
                  if (corrected) return null
                  return <p key={key} role="alert" className="ml-11 text-sm text-destructive">互动学习卡片未能生成，导师正在调整讲解。</p>
                }
                const call = messages.flatMap(item => item.tool_calls ?? []).find(item => item.id === message.tool_call_id)
                if (!call) return null
                return <div key={key} className="sm:ml-11"><MentorAppView message={message} args={call.args} accessToken={accessToken} onQuestion={send} onContext={updateContext} /></div>
              }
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
            <Textarea ref={input} value={question} maxLength={4000} onChange={event => setQuestion(event.target.value)} aria-label="向英语导师提问" placeholder="写下你的英语问题，或贴上一句想理解的英文…" rows={2} className="min-h-12 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(question) } }} />
            {busy ? <Button type="button" size="icon" variant="outline" aria-label="停止回答" onClick={() => request.current?.abort()}><Square className="size-4" /></Button> : <Button type="submit" size="icon" disabled={!question.trim()} aria-label="发送问题" className="shrink-0 rounded-xl"><ArrowUp className="size-5" /></Button>}
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">Enter 发送 · Shift + Enter 换行 · 在例句与语境中理解英语</p>
        </form>
      </div>
    </div>
  )
}
