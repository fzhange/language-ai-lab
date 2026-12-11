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

export type MentorQuestion = { id: string; type: 'human'; content: string }

export interface MentorThread {
  thread_id: string
  updated_at: string
  extracted?: { first_question?: string | null }
}

function mentorHeaders(accessToken: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`
    headers['X-Mentor-Auth'] = 'supabase'
  }
  return headers
}

async function readMentorJson<T>(response: Response, error: string): Promise<T> {
  if (response.status === 401) throw new Error('请重新登录后查看意境对话。')
  if (!response.ok) throw new Error(`${error}（HTTP ${response.status}）。`)
  return response.json()
}

export async function createMentorThread(threadId: string, accessToken: string, signal: AbortSignal) {
  const response = await fetch(`${LANGGRAPH_URL}/threads`, {
    method: 'POST', headers: mentorHeaders(accessToken), signal,
    body: JSON.stringify({ thread_id: threadId, if_exists: 'do_nothing' }),
  })
  await readMentorJson<MentorThread>(response, '暂时无法保存对话')
}

export async function listMentorThreads(accessToken: string, offset: number, signal: AbortSignal) {
  const pageSize = 20
  const response = await fetch(`${LANGGRAPH_URL}/threads/search`, {
    method: 'POST', headers: mentorHeaders(accessToken), signal,
    body: JSON.stringify({
      limit: pageSize + 1, offset, sort_by: 'updated_at', sort_order: 'desc',
      select: ['thread_id', 'updated_at'], extract: { first_question: 'values.messages[0].content' },
    }),
  })
  const entries = await readMentorJson<MentorThread[]>(response, '暂时无法加载历史对话')
  return { threads: entries.slice(0, pageSize), more: entries.length > pageSize }
}

export async function readMentorThread(threadId: string, accessToken: string, signal: AbortSignal) {
  const response = await fetch(`${LANGGRAPH_URL}/threads/${encodeURIComponent(threadId)}/state`, {
    headers: mentorHeaders(accessToken), signal,
  })
  const state = await readMentorJson<{ values?: { messages?: MentorMessage[] } }>(response, '暂时无法打开对话')
  return state.values?.messages ?? []
}

export async function deleteMentorTurn(threadId: string, questionId: string, accessToken: string, signal: AbortSignal) {
  const response = await fetch(`${LANGGRAPH_URL}/threads/${encodeURIComponent(threadId)}/runs/wait`, {
    method: 'POST', headers: mentorHeaders(accessToken), signal,
    body: JSON.stringify({
      assistant_id: 'english-mentor', input: { delete_turn: questionId },
      multitask_strategy: 'reject', durability: 'sync',
    }),
  })
  if (response.status === 409) throw new Error('导师正在处理这段对话，请稍后再删除。')
  const state = await readMentorJson<{ messages?: MentorMessage[] }>(response, '暂时无法删除这一轮')
  if (!Array.isArray(state?.messages) || state.messages.some(message => message.id === questionId)) {
    throw new Error('暂时无法确认删除结果，请重试。')
  }
  return state.messages
}

export function withoutMentorTurn(messages: MentorMessage[], questionId: string) {
  const start = messages.findIndex(message => message.type === 'human' && message.id === questionId)
  if (start === -1) return messages
  const end = messages.findIndex((message, index) => index > start && message.type === 'human')
  return [...messages.slice(0, start), ...(end === -1 ? [] : messages.slice(end))]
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
  question: MentorQuestion
  saved?: { threadId: string; accessToken: string }
  signal: AbortSignal
  onMessages: (messages: MentorMessage[]) => void
}): Promise<MentorMessage[]> {
  let latest = options.messages
  let authoritative: MentorMessage[] = []
  const { question, saved } = options
  const route = saved ? `/threads/${encodeURIComponent(saved.threadId)}/runs/stream` : '/runs/stream'
  const response = await fetch(`${LANGGRAPH_URL}${route}`, {
    method: 'POST', signal: options.signal,
    headers: mentorHeaders(saved?.accessToken ?? null),
    body: JSON.stringify({
      assistant_id: 'english-mentor',
      input: saved ? { question: { id: question.id, content: question.content } } : { messages: options.messages },
      config: { recursion_limit: 12 },
      stream_mode: ['messages-tuple', 'values'], on_disconnect: 'cancel',
      ...(saved ? { multitask_strategy: 'reject', durability: 'sync' } : { on_completion: 'delete' }),
    }),
  })
  await readEventStream(response, (event, data) => {
    if (event === 'error') {
      const detail = data as { message?: string }
      throw new Error(detail.message ?? '导师暂时无法回答，请稍后重试。')
    }
    if (event === 'values') {
      const value = data as { messages?: MentorMessage[] }
      if (Array.isArray(value.messages) && value.messages.some(message => message.id === question.id)) {
        latest = value.messages
        authoritative = latest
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
  const start = authoritative.findIndex(message => message.id === question.id)
  const end = authoritative.findIndex((message, index) => index > start && message.type === 'human')
  const final = authoritative.at(end < 0 ? -1 : end - 1)
  if (start < 0 || final?.type !== 'ai' || final.tool_calls?.length || !messageText(final).trim()) throw new Error('回答连接已中断，请重试。')
  return authoritative
}
