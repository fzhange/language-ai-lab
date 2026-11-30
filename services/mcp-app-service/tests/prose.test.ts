import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { renderProse } from '../src/prose.js'

function render(text: string) {
  const { document } = new JSDOM().window
  const container = document.createElement('div')
  container.append(renderProse(text, document))
  return container
}

test('renders paragraphs, key contrasts, expressions, and lists as semantic elements', () => {
  const container = render('重点是 **排除** 还是 **追加**。\n\n- `except`：排除。\n- `besides`：追加。\n\n## 用语境判断\n\n看 *also* 或 *only*。')
  assert.equal(container.querySelectorAll(':scope > p').length, 2)
  assert.equal(container.querySelectorAll('strong').length, 2)
  assert.equal(container.querySelectorAll('ul > li').length, 2)
  assert.deepEqual([...container.querySelectorAll('code')].map(element => element.textContent), ['except', 'besides'])
  assert.equal(container.querySelector('h4')?.textContent, '用语境判断')
  assert.equal(container.querySelectorAll('em').length, 2)
  assert.ok(!container.textContent?.includes('**'))
})

test('spaces old plain text at sentence boundaries without losing or reordering content', () => {
  for (const text of [
    '核心不是背规则，而是看这个介词做的事：它是从整体里扣掉一项，还是再加上一项。'.repeat(12),
    'The meaning depends on context. Notice whether the sentence adds someone or excludes someone. '.repeat(8).trim(),
  ]) {
    const container = render(text)
    assert.ok(container.querySelectorAll(':scope > p').length > 1)
    assert.equal(container.textContent, text)
  }
})

test('keeps HTML, unsafe links, and external images inert', () => {
  const container = render('Before <img src=x onerror="alert(1)"> after.\n\n<script>alert(1)</script>\n\n[expression](javascript:alert%281%29) ![example](https://example.com/image.png)')
  assert.equal(container.querySelectorAll('script,img,a,iframe,object').length, 0)
  assert.ok(container.textContent?.includes('<img src=x onerror="alert(1)">'))
  assert.ok(container.textContent?.includes('<script>alert(1)</script>'))
  assert.ok(container.textContent?.includes('expression example'))
  assert.equal(container.querySelectorAll('[onclick],[onerror],[href],[src]').length, 0)
})

test('supports ordered lists and code without interpreting code as markup', () => {
  const container = render('3. First\n4. Second\n\n```html\n<img src=x>\n```')
  assert.equal(container.querySelector('ol')?.getAttribute('start'), '3')
  assert.equal(container.querySelectorAll('ol > li').length, 2)
  assert.equal(container.querySelector('pre > code')?.textContent, '<img src=x>')
  assert.equal(container.querySelectorAll('img').length, 0)
})
