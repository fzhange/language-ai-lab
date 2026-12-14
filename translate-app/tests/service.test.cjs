const { test } = require('node:test')
const assert = require('node:assert/strict')
const { validateUrl, validateRequest, checkConnection } = require('../electron/service.cjs')

const request = { text: 'Hello', source_language: 'en', target_language: 'zh' }

test('service URL permits local HTTP and requires HTTPS remotely', () => {
  assert.equal(validateUrl('http://127.0.0.1:2024/'), 'http://127.0.0.1:2024')
  assert.equal(validateUrl('https://example.com/agent/'), 'https://example.com/agent')
  for (const url of ['file:///etc/passwd', 'http://example.com', 'https://user:secret@example.com',
    'https://example.com?token=secret', 'https://example.com#fragment', 'bad', null]) {
    assert.throws(() => validateUrl(url))
  }
})

test('translation input is validated and extra fields are not forwarded', () => {
  assert.deepEqual(validateRequest({ ...request, user_id: 'untrusted' }), request)
  for (const override of [{ text: ' ' }, { text: 42 }, { text: 'x'.repeat(10001) },
    { source_language: 'fr' }, { target_language: 'en' }]) {
    assert.throws(() => validateRequest({ ...request, ...override }))
  }
  assert.equal(validateRequest({ ...request, text: '𠮷'.repeat(10000) }).text.length, 20000)
})

test('checks the native LangGraph health response', async () => {
  assert.equal(await checkConnection('http://localhost:2024', { fetchImpl: async () => Response.json({ ok: true }) }), true)
  await assert.rejects(checkConnection('http://localhost:2024', { fetchImpl: async () => Response.json({ ok: false }) }), /not a healthy/)
})
