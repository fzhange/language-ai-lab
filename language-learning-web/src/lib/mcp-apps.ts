import { Client, StreamableHTTPClientTransport, type Tool } from '@modelcontextprotocol/client'
import { MCP_APP_URL } from './config'

export function resourceUri(tool: Tool): string | undefined {
  const modern = (tool._meta?.ui as { resourceUri?: unknown } | undefined)?.resourceUri
  const value = modern ?? tool._meta?.['ui/resourceUri']
  return typeof value === 'string' && value.startsWith('ui://') ? value : undefined
}

export async function connectTeachingApps(accessToken: string | null) {
  const client = new Client({ name: 'Language Lab web', version: '0.1.0' }, {
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
  })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(MCP_APP_URL, window.location.origin), {
      requestInit: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    }))
    return client
  } catch (error) { await client.close().catch(() => {}); throw error }
}
