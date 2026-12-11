import { afterEach, describe, expect, it, vi } from 'vitest'
import { askMentor, boundedHistory, readEventStream, type MentorMessage, type MentorQuestion } from './mentor'

afterEach(() => vi.unstubAllGlobals())

function stream(text: string, size = 3) {
  const bytes = new TextEncoder().encode(text)
  return new Response(new ReadableStream({ start(controller) {
    for (let index = 0; index < bytes.length; index += size) controller.enqueue(bytes.slice(index, index + size))
    controller.close()
  } }))
}

describe('mentor stream', () => {
  it('preserves split UTF-8, CRLF boundaries, and the final undelimited event', async () => {
    const events: unknown[] = []
    await readEventStream(stream('event: values\r\ndata: {"text":"理解英语"}\r\n\r\nevent: end\ndata: {}'), (event, data) => events.push([event, data]))
    expect(events).toEqual([['values', { text: '理解英语' }], ['end', {}]])
  })

  it('sends only the new question to a saved thread and keeps streamed tool results', async () => {
    const question: MentorQuestion = { id: 'user-1', type: 'human', content: 'Why?' }
    const input: MentorMessage[] = [{ id: 'old', type: 'human', content: 'Earlier question' }, question]
    const output: MentorMessage[] = [...input,
      { id: 'ai-1', type: 'ai', content: 'Searching notes.', tool_calls: [{ id: 'tool-1', name: 'search_knowledge', args: { query: 'tense' } }] },
      { id: 'result-1', type: 'tool', content: 'A note.', name: 'search_knowledge', tool_call_id: 'tool-1' },
      { id: 'ai-2', type: 'ai', content: 'Here is the answer.' },
    ]
    const fetch = vi.fn().mockResolvedValue(stream(`event: values\ndata: ${JSON.stringify({ messages: input })}\n\nevent: messages\ndata: ${JSON.stringify([{ id: 'ai-1', type: 'AIMessageChunk', content: 'Searching notes.' }, { langgraph_node: 'mentor' }])}\n\nevent: values\ndata: ${JSON.stringify({ messages: output })}\n\n`))
    vi.stubGlobal('fetch', fetch)
    const result = await askMentor({ messages: input, question, saved: { threadId: 'thread-1', accessToken: 'secret-jwt' }, signal: new AbortController().signal, onMessages: vi.fn() })
    expect(result).toEqual(output)
    const request = fetch.mock.calls[0][1]
    const body = JSON.parse(request.body)
    expect(fetch.mock.calls[0][0]).toMatch(/\/threads\/thread-1\/runs\/stream$/)
    expect(body.config).toEqual({ recursion_limit: 12 })
    expect(body.on_completion).toBeUndefined()
    expect(body.on_disconnect).toBe('cancel')
    expect(request.headers.Authorization).toBe('Bearer secret-jwt')
    expect(request.headers['X-Mentor-Auth']).toBe('supabase')
    expect(request.body).not.toContain('secret-jwt')
    expect(body.input).toEqual({ question: { id: question.id, content: question.content } })
  })

  it('surfaces stream errors and incomplete responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(stream('event: error\ndata: {"message":"Teaching unavailable"}\n\n'))
      .mockResolvedValueOnce(stream('event: metadata\ndata: {}\n\n')))
    const question: MentorQuestion = { id: 'user-1', type: 'human', content: 'Why?' }
    const options = { messages: [question], question, signal: new AbortController().signal, onMessages: vi.fn() }
    await expect(askMentor(options)).rejects.toThrow('Teaching unavailable')
    await expect(askMentor(options)).rejects.toThrow('回答连接已中断')
  })
})

describe('mentor history', () => {
  it('bounds turns without orphaning a tool result', () => {
    const messages: MentorMessage[] = Array.from({ length: 12 }, (_, index) => [
      { type: 'human', content: `Question ${index}` },
      { type: 'ai', content: '', tool_calls: [{ id: `t${index}`, name: 'search_knowledge', args: {} }] },
      { type: 'tool', tool_call_id: `t${index}`, content: 'Note' },
      { type: 'ai', content: 'Explanation' },
    ]).flat()
    const result = boundedHistory(messages)
    expect(result).toHaveLength(40)
    expect(result[0].content).toBe('Question 2')
    expect(result[2].tool_call_id).toBe(result[1].tool_calls![0].id)
  })
})
