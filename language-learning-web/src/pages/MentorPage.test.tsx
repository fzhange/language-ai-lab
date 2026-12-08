// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MentorMessage } from '../lib/mentor'

const auth = vi.hoisted(() => ({ user: { id: 'reader' } as { id: string } | null, accessToken: null }))
const ask = vi.hoisted(() => vi.fn())
vi.mock('../lib/auth', () => ({ useAuth: () => auth }))
vi.mock('../lib/mentor', async importOriginal => ({ ...await importOriginal<object>(), askMentor: ask }))
import { MentorPage } from './MentorPage'

// jsdom has no WebGL; keep the welcome canvas' getContext call silent in tests.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

afterEach(() => { cleanup(); ask.mockReset(); auth.user = { id: 'reader' } })

describe('Imagery conversation', () => {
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
    expect(ask.mock.calls[1][0].userId).toBe('reader')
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
