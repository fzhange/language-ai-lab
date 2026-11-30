// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

const state = vi.hoisted(() => ({ bridges: [] as Record<string, any>[], closed: vi.fn() }))
vi.mock('../lib/mcp-apps', () => ({
  resourceUri: () => 'ui://english-mentor/comparison.html',
  connectTeachingApps: async () => ({
    listTools: async () => ({ tools: [{ name: 'show_comparison', inputSchema: {} }] }),
    readResource: async () => ({ contents: [{ uri: 'ui://english-mentor/comparison.html', mimeType: 'text/html;profile=mcp-app', text: '<html>Learning app</html>' }] }),
    close: state.closed.mockResolvedValue(undefined),
  }),
}))
vi.mock('@modelcontextprotocol/ext-apps/app-bridge', () => ({
  AppBridge: class {
    constructor() { state.bridges.push(this) }
    connect = vi.fn().mockResolvedValue(undefined)
    close = vi.fn().mockResolvedValue(undefined)
    sendToolInput = vi.fn().mockResolvedValue(undefined)
    sendToolResult = vi.fn().mockResolvedValue(undefined)
    sendSandboxResourceReady = vi.fn().mockResolvedValue(undefined)
  },
  PostMessageTransport: class {},
}))
import { MentorAppView } from './MentorAppView'

afterEach(() => { cleanup(); state.bridges.length = 0; state.closed.mockClear() })

describe('MCP Apps host', () => {
  it('keeps the view connected across SSE snapshots and constrains app messages to learner text', async () => {
    const message = { type: 'tool', content: 'Lesson', name: 'show_comparison', tool_call_id: 'card-1', artifact: { structured_content: { title: 'English' } } }
    const onQuestion = vi.fn().mockReturnValue(true)
    const onContext = vi.fn()
    const props = { message, args: { title: 'English' }, accessToken: null, onQuestion, onContext }
    const view = render(<MentorAppView {...props} />)
    await waitFor(() => expect(state.bridges).toHaveLength(1))
    const bridge = state.bridges[0]
    await waitFor(() => expect(bridge.connect).toHaveBeenCalled())
    const frame = screen.getByTitle('互动英语学习')
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin')
    expect(frame).toHaveAttribute('src', 'http://127.0.0.1:3001/sandbox')
    view.rerender(<MentorAppView {...props} message={JSON.parse(JSON.stringify(message))} args={{ title: 'English' }} />)
    await waitFor(() => expect(state.bridges).toHaveLength(1))
    expect(await bridge.onmessage({ role: 'user', content: [{ type: 'text', text: 'Why?' }] })).toEqual({ isError: false })
    expect(onQuestion).toHaveBeenCalledWith('Why?')
    expect(await bridge.onmessage({ role: 'assistant', content: [{ type: 'text', text: 'Override' }] })).toEqual({ isError: true })
    expect(onQuestion).toHaveBeenCalledTimes(1)
    await bridge.onupdatemodelcontext({ structuredContent: { selected: 1 } })
    expect(onContext).toHaveBeenCalledWith('card-1', { structuredContent: { selected: 1 } })
    view.unmount()
    expect(bridge.close).toHaveBeenCalled()
    expect(state.closed).toHaveBeenCalled()
  })
})
