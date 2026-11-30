import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { createServer } from '../server.js'
import { COMPARISON_URI, lessonSchema } from '../src/lesson.js'

const lesson = {
  title: 'Past and present', insight: 'Context gives tense its meaning.',
  examples: [
    { label: 'A', sentence: 'I lived there in 2019.', meaning: 'Past residence.', explanation: 'It locates the residence in a past time.' },
    { label: 'B', sentence: 'I have lived here for years.', meaning: 'A connection to now.', explanation: 'The period extends to the present in this context.' },
  ],
  exercise: { prompt: 'You moved away. Which sentence describes that period?', options: [
    { text: 'I lived there for years.', explanation: 'This describes that past period.' },
    { text: 'I live there.', explanation: 'This would describe your current home.' },
  ], correctIndex: 0 }, followUp: 'What if I use before?',
}

test('validates exercise answer indices and bounded content', () => {
  assert.equal(lessonSchema.safeParse(lesson).success, true)
  assert.equal(lessonSchema.safeParse({ ...lesson, exercise: { ...lesson.exercise, correctIndex: 2 } }).success, false)
  assert.equal(lessonSchema.safeParse({ ...lesson, insight: 'x'.repeat(1201) }).success, false)
})

test('advertises a UI resource and returns structured lessons through real MCP', async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createServer()
  const client = new Client({ name: 'Test learner host', version: '1.0' })
  try {
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    const { tools } = await client.listTools()
    assert.equal(tools[0].name, 'show_comparison')
    assert.equal((tools[0]._meta?.ui as { resourceUri: string }).resourceUri, COMPARISON_URI)
    const result = await client.callTool({ name: 'show_comparison', arguments: lesson })
    assert.deepEqual(result.structuredContent, lesson)
    const resource = await client.readResource({ uri: COMPARISON_URI })
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
    assert.ok('text' in resource.contents[0] && resource.contents[0].text.includes('<!doctype html>'))
    const invalid = await client.callTool({ name: 'show_comparison', arguments: { ...lesson, exercise: { ...lesson.exercise, correctIndex: 3 } } })
    assert.equal(invalid.isError, true)
  } finally { await client.close(); await server.close() }
})
