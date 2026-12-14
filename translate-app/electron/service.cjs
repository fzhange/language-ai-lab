const MAX_TEXT_LENGTH = 10000
const DEFAULT_URL = 'http://127.0.0.1:2024'

function validateUrl(value) {
  if (typeof value !== 'string') throw new Error('Enter a valid service URL.')
  let url
  try { url = new URL(value) } catch { throw new Error('Enter a valid service URL.') }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!['http:', 'https:'].includes(url.protocol) || (url.protocol === 'http:' && !local)) {
    throw new Error('Use HTTPS for remote services, or HTTP for localhost.')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('The service URL must not contain credentials, a query, or a fragment.')
  }
  return url.toString().replace(/\/+$/, '')
}

function validateRequest(request) {
  if (!request || typeof request.text !== 'string' || !request.text.trim()) {
    throw new Error('Enter some text to translate.')
  }
  if ([...request.text].length > MAX_TEXT_LENGTH) throw new Error('Text is limited to 10,000 characters.')
  if (!['en', 'zh'].includes(request.source_language) || !['en', 'zh'].includes(request.target_language)
      || request.source_language === request.target_language) {
    throw new Error('Choose English to Chinese or Chinese to English.')
  }
  return { text: request.text, source_language: request.source_language, target_language: request.target_language }
}

function headers(apiKey) {
  return { 'Content-Type': 'application/json', ...(apiKey ? { 'x-api-key': apiKey } : {}) }
}

async function checkConnection(url, { apiKey, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${validateUrl(url)}/ok`, {
    headers: headers(apiKey), signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  if (!response.ok) throw new Error(`Service returned HTTP ${response.status}.`)
  const body = await response.json()
  if (body?.ok !== true) throw new Error('This address is not a healthy LangGraph service.')
  return true
}

module.exports = { DEFAULT_URL, MAX_TEXT_LENGTH, validateUrl, validateRequest, checkConnection }
