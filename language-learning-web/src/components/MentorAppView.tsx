import { useEffect, useMemo, useRef, useState } from 'react'
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { Button } from './ui/button'
import { MCP_SANDBOX_URL } from '../lib/config'
import { connectTeachingApps, resourceUri } from '../lib/mcp-apps'
import type { MentorMessage } from '../lib/mentor'

interface Props {
  message: MentorMessage
  args: Record<string, unknown>
  accessToken: string | null
  onQuestion: (question: string) => boolean
  onContext: (id: string, context: Record<string, unknown>) => void
}

export function MentorAppView({ message, args, accessToken, onQuestion, onContext }: Props) {
  const serialized = JSON.stringify({ name: message.name, id: message.tool_call_id, data: message.artifact?.structured_content, args })
  // SSE values snapshots recreate message objects. Keep the app mounted and its
  // learner selections intact when the surrounding answer finishes streaming.
  const lesson = useMemo(() => JSON.parse(serialized) as {
    name: string; id: string; data: Record<string, unknown>; args: Record<string, unknown>
  }, [serialized])
  const frame = useRef<HTMLIFrameElement>(null)
  const callbacks = useRef({ onQuestion, onContext })
  useEffect(() => { callbacks.current = { onQuestion, onContext } }, [onQuestion, onContext])
  const [height, setHeight] = useState(580)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    const timeout = window.setTimeout(() => { if (!disposed) setStatus('error') }, 20000)
    void (async () => {
      const sandboxUrl = new URL(MCP_SANDBOX_URL, window.location.origin)
      if (sandboxUrl.origin === window.location.origin) throw new Error('The sandbox needs a separate origin.')
      const client = await connectTeachingApps(accessToken)
      cleanup = () => { void client.close().catch(() => {}) }
      if (disposed) { cleanup(); return }
      const tools = await client.listTools()
      const tool = tools.tools.find(item => item.name === lesson.name && item.name === 'show_comparison')
      if (!tool) throw new Error('Teaching tool is missing.')
      const uri = resourceUri(tool)
      if (!uri) throw new Error('Teaching tool has no UI resource.')
      const resource = await client.readResource({ uri })
      const html = resource.contents.find(item => item.uri === uri && item.mimeType === 'text/html;profile=mcp-app' && 'text' in item)
      if (!html || !('text' in html)) throw new Error('Teaching UI is unavailable.')
      if (disposed) { cleanup(); return }
      const iframe = frame.current!
      const bridge = new AppBridge(null, { name: 'Language Lab', version: '0.1.0' }, {
        message: { text: {} }, updateModelContext: { text: {}, structuredContent: {} },
        sandbox: { csp: { connectDomains: [], resourceDomains: [] } },
      }, { hostContext: { theme: 'light', displayMode: 'inline', availableDisplayModes: ['inline'],
        platform: 'web', locale: navigator.language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        toolInfo: { id: lesson.id, tool },
      } })
      cleanup = () => { void bridge.close().catch(() => {}); void client.close().catch(() => {}) }
      bridge.onsandboxready = () => { void bridge.sendSandboxResourceReady({ html: html.text, sandbox: 'allow-scripts allow-same-origin' }).catch(() => setStatus('error')) }
      bridge.oninitialized = () => {
        void (async () => {
          await bridge.sendToolInput({ arguments: lesson.args })
          await bridge.sendToolResult({ content: [{ type: 'text', text: 'Interactive English lesson' }], structuredContent: lesson.data })
          if (!disposed) { window.clearTimeout(timeout); setStatus('ready') }
        })().catch(() => { if (!disposed) setStatus('error') })
      }
      bridge.onsizechange = ({ height: nextHeight }) => { if (!disposed && Number.isFinite(nextHeight)) setHeight(Math.max(240, Math.min(1600, nextHeight!))) }
      bridge.onmessage = async ({ role, content }) => {
        if (role !== 'user' || content.some(block => block.type !== 'text')) return { isError: true }
        const question = content.map(block => block.type === 'text' ? block.text : '').join('\n').trim()
        return { isError: !question || question.length > 4000 || !callbacks.current.onQuestion(question) }
      }
      bridge.onupdatemodelcontext = async context => {
        if (JSON.stringify(context).length > 12000) throw new Error('Learning context is too large.')
        callbacks.current.onContext(lesson.id, context)
        return {}
      }
      await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!))
      if (disposed) { cleanup(); return }
      iframe.src = sandboxUrl.href
    })().catch(() => { cleanup(); if (!disposed) setStatus('error') })
    return () => { disposed = true; window.clearTimeout(timeout); cleanup() }
  }, [lesson, accessToken, retry])

  return (
    <section className="my-4 overflow-hidden rounded-2xl border bg-card shadow-sm" aria-label="互动学习卡片">
      {status === 'loading' && <p role="status" className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在准备互动学习卡片…</p>}
      {status === 'error' && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-5"><p className="text-sm text-muted-foreground">互动卡片暂时无法加载，请检查教学服务。</p><Button variant="outline" size="sm" onClick={() => { setStatus('loading'); setRetry(value => value + 1) }}><RefreshCw className="size-4" />重新加载</Button></div>}
      <iframe ref={frame} title="互动英语学习" sandbox="allow-scripts allow-same-origin" referrerPolicy="strict-origin-when-cross-origin" className={`block w-full border-0 ${status !== 'ready' ? 'h-0' : ''}`} style={status === 'ready' ? { height } : undefined} />
    </section>
  )
}
