import { readFile } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/server'
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { COMPARISON_URI, comparisonResult, lessonSchema } from './src/lesson.js'

export function createServer() {
  const server = new McpServer({ name: 'Language Lab teaching apps', version: '0.1.0' })
  registerAppTool(server, 'show_comparison', {
    title: 'Explore English in context',
    description: 'Teach differences in English meaning, grammar, or word choice with an explanation of the underlying logic, 2–4 contextual examples, and one comprehension exercise. Use when interaction helps understanding. The insight explains why all compared expressions differ and why the learner may confuse them; it must not be just a checklist of rules or keywords. Cover alternative readings in context, qualify usage clues, and explain what each exercise option communicates. Match the learner’s language.',
    inputSchema: lessonSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: COMPARISON_URI } },
  }, async (lesson) => comparisonResult(lesson))
  registerAppResource(server, 'English comparison', COMPARISON_URI, {
    mimeType: RESOURCE_MIME_TYPE,
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
  }, async () => ({
    contents: [{ uri: COMPARISON_URI, mimeType: RESOURCE_MIME_TYPE,
      text: await readFile(new URL('./dist/comparison.html', import.meta.url), 'utf8'),
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
    }],
  }))
  return server
}
