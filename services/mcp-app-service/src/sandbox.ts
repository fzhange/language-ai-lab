// Fixed, trusted proxy. Teaching HTML never executes on the web client's origin.
if (window.parent === window) throw new Error('Sandbox must be embedded.')
const hostOrigin = new URL(document.referrer).origin
const ownOrigin = window.location.origin
if (hostOrigin === ownOrigin) throw new Error('The teaching sandbox must have a separate origin.')
const inner = document.createElement('iframe')
inner.title = 'Interactive English lesson'
inner.setAttribute('sandbox', 'allow-scripts allow-same-origin')
document.body.replaceChildren(inner)
let loaded = false
window.addEventListener('message', event => {
  if (event.source === window.parent && event.origin === hostOrigin) {
    if (event.data?.method === 'ui/notifications/sandbox-resource-ready') {
      if (loaded || typeof event.data.params?.html !== 'string') return
      loaded = true
      // srcdoc inherits the proxy's header CSP. No network, navigation, or forms.
      inner.srcdoc = event.data.params.html
    } else if (loaded) inner.contentWindow?.postMessage(event.data, ownOrigin)
  } else if (event.source === inner.contentWindow && event.origin === ownOrigin) {
    // The view must not replace its own sandbox resource.
    if (event.data?.method?.startsWith('ui/notifications/sandbox-')) return
    window.parent.postMessage(event.data, hostOrigin)
  }
})
window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} }, hostOrigin)
