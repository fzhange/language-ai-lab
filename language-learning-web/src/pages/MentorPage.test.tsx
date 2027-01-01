// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MentorMessage } from '../lib/mentor'
vi.mock('botkin', () => ({ Bot: () => null }))

const auth = vi.hoisted(() => ({ user: { id: 'reader' } as { id: string } | null, accessToken: null as string | null }))
const { ask, create, list, read, remove } = vi.hoisted(() => ({ ask: vi.fn(), create: vi.fn(), list: vi.fn(), read: vi.fn(), remove: vi.fn() }))
vi.mock('../lib/auth', () => ({ useAuth: () => auth }))
vi.mock('../lib/mentor', async importOriginal => ({
  ...await importOriginal<object>(), askMentor: ask, createMentorThread: create, listMentorThreads: list, readMentorThread: read, deleteMentorTurn: remove,
}))
import { MentorPage } from './MentorPage'

afterEach(() => {
  cleanup()
  for (const mock of [ask, create, list, read, remove]) mock.mockReset()
  window.localStorage.removeItem('mentor-sidebar-width')
  window.localStorage.removeItem('mentor-sidebar-collapsed')
  auth.user = { id: 'reader' }
  auth.accessToken = null
  vi.unstubAllGlobals()
})

describe('Imagery conversation', () => {
  it('keeps Enter as a newline on touch screens and sends with the explicit button', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    ask.mockImplementation(async ({ messages, onMessages }) => {
      const result = [...messages, { type: 'ai', content: 'Consider the context.' }]
      onMessages(result)
      return result
    })
    render(<MentorPage />)
    const input = screen.getByRole('textbox', { name: '向意境提问' })
    await userEvent.type(input, 'First line{Enter}Second line')
    expect(input).toHaveValue('First line\nSecond line')
    expect(ask).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: '发送问题' }))
    expect(await screen.findByText('Consider the context.')).toBeInTheDocument()
    expect(ask.mock.calls[0][0].question.content).toBe('First line\nSecond line')
  })

  it('restores the history panel width and keeps the selected thread open when the panel collapses', async () => {
    auth.accessToken = 'signed-in-session'
    list.mockResolvedValue({ threads: [{ thread_id: 'saved', extracted: { first_question: 'Saved question' } }], more: false })
    read.mockResolvedValue([{ id: 'question', type: 'human', content: 'Saved question' }, { type: 'ai', content: 'Saved answer' }])
    const user = userEvent.setup()
    const view = render(<MentorPage />)
    await user.click(await screen.findByRole('button', { name: 'Saved question' }))
    expect(await screen.findByText('Saved answer')).toBeInTheDocument()

    const separator = screen.getByRole('separator', { name: '调整历史对话宽度' })
    separator.focus()
    await user.keyboard('{ArrowRight}')
    expect(separator).toHaveAttribute('aria-valuenow', '272')
    await user.click(screen.getByRole('button', { name: '收起历史对话' }))
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(screen.getByText('Saved answer')).toBeInTheDocument()
    expect(read).toHaveBeenCalledTimes(1)

    view.unmount()
    render(<MentorPage />)
    const expand = screen.getByRole('button', { name: '展开历史对话' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    await user.click(expand)
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '272')
  })

  it('submits a learner question and preserves completed history for a follow-up', async () => {
    ask.mockImplementation(async ({ messages, onMessages }) => {
      const result: MentorMessage[] = [...messages, { id: crypto.randomUUID(), type: 'ai', content: 'Meaning comes from context.' }]
      onMessages(result)
      return result
    })
    render(<MentorPage />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'Why use this tense?{Enter}')
    expect(await screen.findByText('Meaning comes from context.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: '停止回答' })).not.toBeInTheDocument())
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'What about yesterday?{Enter}')
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls[1][0].messages.map((message: MentorMessage) => message.type)).toEqual(['human', 'ai', 'human'])
    expect(ask.mock.calls[1][0].saved).toBeUndefined()
  })

  it('cancels an in-flight answer, supports retry, and prevents simultaneous requests', async () => {
    ask.mockImplementation(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    }))
    render(<MentorPage />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'Explain lend.{Enter}')
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'Another question{Enter}')
    expect(ask).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '停止回答' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('已停止回答')
    expect(ask.mock.calls[0][0].signal.aborted).toBe(true)
    await user.click(screen.getByRole('button', { name: '重新回答' }))
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls[1][0].messages).toHaveLength(1)
    expect(ask.mock.calls[1][0].messages[0].content).toBe('Explain lend.')
    expect(ask.mock.calls[1][0].question.id).toBe(ask.mock.calls[0][0].question.id)
  })

  it('creates a saved conversation and reopens it for a follow-up after remount', async () => {
    auth.accessToken = 'signed-in-session'
    list.mockResolvedValue({ threads: [], more: false })
    let transcript: MentorMessage[] = []
    ask.mockImplementation(async ({ messages, onMessages }) => {
      transcript = [...messages, { type: 'ai', content: 'Start with the context.' }]
      onMessages(transcript)
      return transcript
    })
    const user = userEvent.setup()
    const view = render(<MentorPage />)
    expect(create).not.toHaveBeenCalled()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'Why this tense?{Enter}')
    expect(await screen.findByText('Start with the context.')).toBeInTheDocument()
    const [threadId] = create.mock.calls[0]
    view.unmount()

    list.mockResolvedValue({ threads: [{ thread_id: threadId, extracted: { first_question: 'Why this tense?' } }], more: false })
    read.mockResolvedValue(transcript)
    render(<MentorPage />)
    const sidebar = within(screen.getByRole('navigation', { name: '历史对话' }))
    const savedChat = await sidebar.findByRole('button', { name: 'Why this tense?' })
    await user.click(savedChat)
    expect(await screen.findByText('Start with the context.')).toBeInTheDocument()
    expect(savedChat).toHaveAttribute('aria-current', 'true')
    expect(within(screen.getByRole('region', { name: '当前对话' })).getByRole('heading', { name: 'Why this tense?' })).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'What about yesterday?{Enter}')
    expect(create).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[1][0].saved).toEqual({ threadId, accessToken: auth.accessToken })
    expect(ask.mock.calls[1][0].messages.map((message: MentorMessage) => message.type)).toEqual(['human', 'ai', 'human'])
  })

  it('confirms a saved turn deletion and preserves the other turns even after a failed attempt', async () => {
    auth.accessToken = 'signed-in-session'
    const transcript: MentorMessage[] = [
      { id: 'first-question', type: 'human', content: 'First question' },
      { type: 'ai', content: 'First answer' },
      { id: 'second-question', type: 'human', content: 'Second question' },
      { type: 'ai', content: 'Second answer' },
    ]
    list.mockResolvedValue({ threads: [{ thread_id: 'saved', extracted: { first_question: 'First question' } }], more: false })
    read.mockResolvedValue(transcript)
    remove.mockRejectedValueOnce(new Error('请稍后重试。')).mockResolvedValueOnce(transcript.slice(2))
    const user = userEvent.setup()
    render(<MentorPage />)
    const sidebar = within(screen.getByRole('navigation', { name: '历史对话' }))
    await user.click(await sidebar.findByRole('button', { name: 'First question' }))
    expect(await screen.findByText('First answer')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: '删除这一轮' })[0])
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(remove).not.toHaveBeenCalled()
    await user.click(screen.getAllByRole('button', { name: '删除这一轮' })[0])
    await user.click(screen.getByRole('alertdialog').querySelector('button[data-variant="destructive"]')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('请稍后重试。')
    expect(screen.getByText('First answer')).toBeInTheDocument()
    list.mockResolvedValue({ threads: [{ thread_id: 'saved', extracted: { first_question: 'Second question' } }], more: false })
    await user.click(screen.getByRole('alertdialog').querySelector('button[data-variant="destructive"]')!)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(remove).toHaveBeenLastCalledWith('saved', 'first-question', auth.accessToken, expect.any(AbortSignal))
    expect(screen.queryByText('First question')).not.toBeInTheDocument()
    expect(screen.queryByText('First answer')).not.toBeInTheDocument()
    expect(screen.getByText('Second answer')).toBeInTheDocument()
    expect(await sidebar.findByRole('button', { name: 'Second question' })).toHaveAttribute('aria-current', 'true')
  })

  it('discards late responses after a new conversation or an account change', async () => {
    let resolve!: (messages: MentorMessage[]) => void
    ask.mockImplementation(() => new Promise(value => { resolve = value }))
    const view = render(<MentorPage />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'My question{Enter}')
    await user.click(screen.getByRole('button', { name: '开始新的导师对话' }))
    await act(async () => { resolve([{ type: 'ai', content: 'Old answer' }]) })
    expect(screen.queryByText('Old answer')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '让语言，看得见。' })).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: '向意境提问' }), 'Private question{Enter}')
    auth.user = { id: 'different-reader' }
    view.rerender(<MentorPage />)
    expect(ask.mock.calls[1][0].signal.aborted).toBe(true)
    expect(screen.queryByText('Private question')).not.toBeInTheDocument()
  })
})
