import { LANGGRAPH_URL } from './config'

export interface MentorMessage {
  id?: string
  type: string
  content: string | (string | { type: string; text?: string })[]
  tool_calls?: { id: string; name: string; args: Record<string, unknown> }[]
  tool_call_id?: string
  name?: string
  status?: string
  artifact?: { structured_content?: Record<string, unknown> }
}

export function messageText(message: MentorMessage): string {
  return typeof message.content === 'string' ? message.content
    : (message.content ?? []).map(block => typeof block === 'string' ? block : block.type === 'text' ? block.text ?? '' : '').join('')
}

// Trim at a user-turn boundary so tool calls and their results stay together.
export function boundedHistory(messages: MentorMessage[]): MentorMessage[] {
  const starts = messages.flatMap((message, index) => message.type === 'human' ? [index] : [])
  let start = starts.at(-10) ?? 0
  while (JSON.stringify(messages.slice(start)).length > 100_000) {
    const next = starts.find(index => index > start)
    if (next === undefined) return []
    start = next
  }
  return messages.slice(start)
}

export async function readEventStream(response: Response, onEvent: (event: string, data: unknown) => void) {
  if (!response.ok) throw new Error(`导师服务暂时无法回答（HTTP ${response.status}）。`)
  if (!response.body) throw new Error('导师服务没有返回回答。')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const dispatch = (frame: string) => {
    let event = 'message'
    const lines: string[] = []
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
    }
    if (!lines.length) return
    onEvent(event, JSON.parse(lines.join('\n')))
  }
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let match: RegExpExecArray | null
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        dispatch(buffer.slice(0, match.index))
        buffer = buffer.slice(match.index + match[0].length)
      }
      if (done) {
        if (buffer.trim()) dispatch(buffer)
        break
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}

export async function askMentor(options: {
  messages: MentorMessage[]
  context: Record<string, unknown>[]
  userId?: string
  accessToken: string | null
  signal: AbortSignal
  onMessages: (messages: MentorMessage[]) => void
}): Promise<MentorMessage[]> {
  let latest = options.messages
  let authoritative = options.messages
  let receivedOutput = false
  const response = await fetch(`${LANGGRAPH_URL}/runs/stream`, {
    method: 'POST', signal: options.signal,
    headers: { 'Content-Type': 'application/json', ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}) },
    body: JSON.stringify({
      assistant_id: 'english-mentor',
      input: { messages: options.messages, lesson_context: options.context },
      config: { configurable: options.userId ? { user_id: options.userId } : {}, recursion_limit: 12 },
      stream_mode: ['messages-tuple', 'values'], on_completion: 'delete', on_disconnect: 'cancel',
    }),
  })
  await readEventStream(response, (event, data) => {
    if (event === 'error') {
      const detail = data as { message?: string }
      throw new Error(detail.message ?? '导师暂时无法回答，请稍后重试。')
    }
    if (event === 'values') {
      const value = data as { messages?: MentorMessage[] }
      if (Array.isArray(value.messages)) {
        latest = value.messages
        authoritative = latest
        receivedOutput = latest.length > options.messages.length
        options.onMessages(latest)
      }
    }
    if (event === 'messages' || event === 'messages-tuple') {
      const [chunk, metadata] = data as [MentorMessage, { langgraph_node?: string }]
      if (metadata?.langgraph_node !== 'mentor' || !['ai', 'AIMessageChunk'].includes(chunk.type)) return
      const text = messageText(chunk)
      if (!text) return
      const index = latest.findIndex(message => message.id === chunk.id && message.type === 'ai')
      if (index < 0) latest = [...latest, { ...chunk, type: 'ai', content: text }]
      else latest = latest.map((message, offset) => offset === index ? { ...message, content: messageText(message) + text } : message)
      options.onMessages(latest)
    }
  })
  const final = authoritative.at(-1)
  if (!receivedOutput || final?.type !== 'ai' || final.tool_calls?.length || !messageText(final).trim()) throw new Error('回答连接已中断，请重试。')
  return authoritative
}
