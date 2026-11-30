import { readFile } from 'node:fs/promises'
import { createMcpExpressApp } from '@modelcontextprotocol/express'
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node'
import cors from 'cors'
import { createServer } from './server.js'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 3001)
const webOrigins = (process.env.WEB_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => new URL(s.trim()).origin)
const app = createMcpExpressApp({ host })
app.use(cors({ origin: webOrigins, exposedHeaders: ['Mcp-Session-Id', 'Mcp-Protocol-Version'] }))
app.use((req, res, next) => {
  const origin = req.get('origin')
  if (origin && !webOrigins.includes(origin)) {
    res.status(403).json({ error: 'Origin is not allowed.' })
    return
  }
  next()
})
app.get('/health', (_req, res) => { res.json({ status: 'ok' }) })

// The sandbox is served on the MCP service origin, separate from the web host.
// Header CSP applies to both the proxy and its inner, inline teaching view.
app.get('/sandbox', async (req, res) => {
  let embeddingOrigin: string
  try { embeddingOrigin = new URL(req.get('referer') ?? '').origin } catch { res.sendStatus(403); return }
  if (!webOrigins.includes(embeddingOrigin)) { res.sendStatus(403); return }
  res.set({
    'Content-Security-Policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'self' about:; base-uri 'none'; form-action 'none'; frame-ancestors ${webOrigins.join(' ')}`,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  })
  res.type('html').send(await readFile(new URL('./dist/sandbox.html', import.meta.url), 'utf8'))
})

app.all('/mcp', async (req, res) => {
  const server = createServer()
  const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on('close', () => {
    void transport.close().catch(() => {})
    void server.close().catch(() => {})
  })
  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (error) {
    console.error('MCP request failed:', error)
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Teaching service request failed.' } })
  }
})
const listener = app.listen(port, host, () => console.log(`Teaching MCP service: http://${host}:${port}/mcp`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => listener.close())
